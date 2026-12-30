/**
 * Persistencia local (IndexedDB con respaldo automático en LocalStorage).
 * - Caché persistente de productos: conserva TODOS los productos permitidos (incluso fuera del
 *   presupuesto actual) ANTES de filtrar por MXN.
 * - Solo almacena datos locales del usuario (perfil, favoritos, historial, tema, caché).
 * - Nunca guarda claves API ni secretos.
 */

import {
  deduplicateCandidates,
  matchesBudget,
  similaritySearch,
  createEmptyProfile
} from "./domain.js";

const DB_NAME = "duelo_de_regalos_web";
const DB_VERSION = 1;
const LS_PREFIX = "duelo_regalos_v1_";

const STORES = Object.freeze({
  META: "meta",
  FAVORITES: "favorites",
  CACHED_PRODUCTS: "cached_products",
  HISTORY: "history"
});

function hasIndexedDb() {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function openDatabase() {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORES.META)) db.createObjectStore(STORES.META);
        if (!db.objectStoreNames.contains(STORES.FAVORITES)) db.createObjectStore(STORES.FAVORITES, { keyPath: "id" });
        if (!db.objectStoreNames.contains(STORES.CACHED_PRODUCTS)) db.createObjectStore(STORES.CACHED_PRODUCTS, { keyPath: "id" });
        if (!db.objectStoreNames.contains(STORES.HISTORY)) db.createObjectStore(STORES.HISTORY, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet(db, store, key) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function idbPut(db, store, value, key) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      const obj = tx.objectStore(store);
      if (key !== undefined) obj.put(value, key);
      else obj.put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbDelete(db, store, key) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbGetAll(db, store) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function idbClear(db, store) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function lsRead(key, fallback) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function lsWrite(key, value) {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export class LocalStorageStore {
  constructor() {
    this.db = null;
  }

  async init() {
    this.db = await openDatabase();
    return this;
  }

  async getMeta(key, fallback = null) {
    if (this.db) {
      const val = await idbGet(this.db, STORES.META, key);
      if (val !== undefined) return val;
    }
    return lsRead(`meta_${key}`, fallback);
  }

  async setMeta(key, value) {
    lsWrite(`meta_${key}`, value);
    if (this.db) {
      await idbPut(this.db, STORES.META, value, key);
    }
  }

  async getProfile() {
    const saved = await this.getMeta("profile", null);
    return saved ? { ...createEmptyProfile(), ...saved } : createEmptyProfile();
  }

  async saveProfile(profile) {
    await this.setMeta("profile", { ...createEmptyProfile(), ...profile });
  }

  async getTheme() {
    return (await this.getMeta("theme", "system")) || "system";
  }

  async saveTheme(theme) {
    const allowed = ["system", "light", "dark"];
    await this.setMeta("theme", allowed.includes(theme) ? theme : "system");
  }

  async getOfflineOnly() {
    return Boolean(await this.getMeta("offlineOnly", false));
  }

  async saveOfflineOnly(flag) {
    await this.setMeta("offlineOnly", Boolean(flag));
  }

  async getFavorites() {
    if (this.db) {
      const items = await idbGetAll(this.db, STORES.FAVORITES);
      if (items.length > 0) return items.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    }
    return lsRead("favorites", []);
  }

  async saveFavorite(candidate) {
    const record = { ...candidate, savedAt: Date.now() };
    const current = await this.getFavorites();
    const next = [record, ...current.filter((item) => item.id !== record.id)];
    lsWrite("favorites", next);
    if (this.db) {
      await idbPut(this.db, STORES.FAVORITES, record);
    }
    return next;
  }

  async removeFavorite(id) {
    const current = await this.getFavorites();
    const next = current.filter((item) => item.id !== id);
    lsWrite("favorites", next);
    if (this.db) {
      await idbDelete(this.db, STORES.FAVORITES, id);
    }
    return next;
  }

  /**
   * Guarda productos en la caché persistente SIN filtrar por presupuesto actual.
   * Deduplica por ID, URL canónica y título normalizado.
   * Respeta `licenseAllowsPersistence !== false`.
   */
  async upsertCachedProducts(candidates) {
    const allowed = (Array.isArray(candidates) ? candidates : []).filter(
      (c) => c && c.id && c.licenseAllowsPersistence !== false
    );
    const existing = await this.getAllCachedProducts();
    const merged = deduplicateCandidates([...allowed, ...existing]);
    const capped = merged.slice(0, 400);

    lsWrite("cached_products", capped);
    if (this.db) {
      await idbClear(this.db, STORES.CACHED_PRODUCTS);
      for (const item of capped) {
        await idbPut(this.db, STORES.CACHED_PRODUCTS, item);
      }
    }
    return capped;
  }

  async getAllCachedProducts() {
    if (this.db) {
      const items = await idbGetAll(this.db, STORES.CACHED_PRODUCTS);
      if (items.length > 0) return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return lsRead("cached_products", []);
  }

  /** Consulta la caché persistente por similitud de tags/texto y filtra presupuesto DESPUÉS. */
  async searchCachedProducts(queryText, profile = null) {
    const all = await this.getAllCachedProducts();
    return similaritySearch(all, queryText, profile);
  }

  async getCachedProductsForProfile(profile) {
    const all = await this.getAllCachedProducts();
    return all.filter((item) => matchesBudget(item, profile));
  }

  async clearCachedProducts() {
    lsWrite("cached_products", []);
    if (this.db) {
      await idbClear(this.db, STORES.CACHED_PRODUCTS);
    }
  }

  async getHistory() {
    if (this.db) {
      const items = await idbGetAll(this.db, STORES.HISTORY);
      if (items.length > 0) return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return lsRead("history", []);
  }

  async addHistoryEntry(entry) {
    const record = {
      id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      ...entry
    };
    const current = await this.getHistory();
    const next = [record, ...current].slice(0, 50);
    lsWrite("history", next);
    if (this.db) {
      await idbPut(this.db, STORES.HISTORY, record);
    }
    return next;
  }

  async clearHistory() {
    lsWrite("history", []);
    if (this.db) {
      await idbClear(this.db, STORES.HISTORY);
    }
  }

  async getDuelState() {
    return await this.getMeta("duelState", null);
  }

  async saveDuelState(state) {
    await this.setMeta("duelState", state);
  }

  async clearAll() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LS_PREFIX)) keys.push(k);
    }
    for (const k of keys) localStorage.removeItem(k);
    if (this.db) {
      await Promise.all([
        idbClear(this.db, STORES.META),
        idbClear(this.db, STORES.FAVORITES),
        idbClear(this.db, STORES.CACHED_PRODUCTS),
        idbClear(this.db, STORES.HISTORY)
      ]);
    }
  }
}
