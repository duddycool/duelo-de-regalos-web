/**
 * Duelo de Regalos — Controlador principal Web / PWA
 * Español MX · Accesible · Cero dependencias externas · Offline-ready
 */

import {
  PROFILE_OPTIONS,
  ExternalStore,
  SourceKind,
  PriceStatus,
  DuelEngine,
  createEmptyProfile,
  isProfileEmpty,
  validateBudget,
  matchesBudget,
  validateHttpsUrl,
  generateSuggestedGenericQueries,
  buildExternalStoreSearchUrl,
  formatPriceMxn,
  formatPriceCheckedLabel,
  deduplicateCandidates
} from "./domain.js";
import { getLocalIdeaCandidates, categoryEmoji } from "./catalog.js";
import { LocalStorageStore } from "./storage.js";
import { getBackendStatus } from "./backend_adapter.js";

const store = new LocalStorageStore();

const state = {
  profile: createEmptyProfile(),
  surpriseMode: true,
  theme: "system",
  offlineOnly: false,
  duel: DuelEngine.start([]),
  favorites: [],
  cachedProducts: [],
  history: [],
  activeTab: "duel",
  historyRecordedForRound: false
};

const STORE_META = [
  { id: ExternalStore.GOOGLE_SHOPPING_MX, label: "Google Shopping MX", icon: "🛍️" },
  { id: ExternalStore.AMAZON_MX, label: "Amazon México", icon: "📦" },
  { id: ExternalStore.MERCADO_LIBRE_MX, label: "Mercado Libre México", icon: "💛" }
];

function $(id) {
  return document.getElementById(id);
}

let toastTimer = null;
function showToast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key === "className") node.className = val;
    else if (key === "text") node.textContent = val;
    else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val !== null && val !== undefined && val !== false) {
      node.setAttribute(key, val === true ? "" : String(val));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function applyTheme(theme) {
  state.theme = theme;
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.setAttribute("data-theme", theme);
  } else {
    root.removeAttribute("data-theme");
  }
  const icons = { system: "🌓", light: "☀️", dark: "🌙" };
  const labels = { system: "Sistema", light: "Claro", dark: "Oscuro" };
  $("theme-icon").textContent = icons[theme] || "🌓";
  $("theme-label").textContent = labels[theme] || "Sistema";
}

function cycleTheme() {
  const order = ["system", "light", "dark"];
  const next = order[(order.indexOf(state.theme) + 1) % order.length];
  applyTheme(next);
  store.saveTheme(next);
  showToast(`Tema: ${next === "system" ? "Sistema" : next === "light" ? "Claro" : "Oscuro"}`);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  for (const btn of document.querySelectorAll(".nav-item")) {
    const active = btn.dataset.tab === tabName;
    btn.setAttribute("aria-selected", String(active));
  }
  for (const panel of document.querySelectorAll(".panel")) {
    panel.classList.toggle("is-active", panel.id === `panel-${tabName}`);
  }
  if (tabName === "saved") {
    renderSavedPanel();
  } else if (tabName === "sources") {
    renderSourcesPanel();
  }
}

function isFavorite(id) {
  return state.favorites.some((f) => f.id === id);
}

async function toggleFavorite(candidate) {
  if (isFavorite(candidate.id)) {
    state.favorites = await store.removeFavorite(candidate.id);
    showToast("Quitado de favoritos");
  } else {
    state.favorites = await store.saveFavorite(candidate);
    showToast("Guardado en favoritos");
  }
  renderSavedBadge();
  renderDuel();
  if (state.activeTab === "saved") renderSavedPanel();
}

function renderSavedBadge() {
  const badge = $("saved-count-badge");
  const count = state.favorites.length;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

function badgeClassFor(sourceKind) {
  if (sourceKind === SourceKind.BACKEND_VERIFIED) return "badge badge-verified";
  if (sourceKind === SourceKind.MANUAL_ENTRY) return "badge badge-manual";
  return "badge badge-idea";
}

function priceSummary(candidate) {
  const formatted = formatPriceMxn(candidate.priceMxn, candidate.currency);
  if (candidate.sourceKind === SourceKind.LOCAL_IDEA && !formatted) {
    return { main: "Sin precio fijo (idea)", meta: "Consulta precios actuales en tiendas MX" };
  }
  if (formatted) {
    const checked = formatPriceCheckedLabel(candidate.priceCheckedAtMillis);
    const statusText = candidate.priceStatus === PriceStatus.VERIFIED_MXN
      ? checked || "Precio verificado"
      : `Precio por confirmar${checked ? " · " + checked : ""}`;
    return { main: formatted, meta: candidate.storeName ? `${candidate.storeName} · ${statusText}` : statusText };
  }
  return { main: "Precio por confirmar", meta: candidate.storeName || "Sin tienda especificada" };
}

function buildDuelCard(candidate, slot) {
  const isA = slot === "A";
  const fav = isFavorite(candidate.id);
  const price = priceSummary(candidate);
  const mediaEl = el("div", { className: "card-visual", "aria-hidden": candidate.imageUrl ? undefined : "true" });

  if (candidate.imageUrl && candidate.imageCacheAllowed === true) {
    const img = el("img", {
      src: candidate.imageUrl,
      alt: `Imagen del producto ${candidate.title}`,
      loading: "lazy",
      referrerpolicy: "no-referrer"
    });
    img.addEventListener("error", () => {
      mediaEl.replaceChildren(document.createTextNode(categoryEmoji(candidate.category)));
    });
    mediaEl.appendChild(img);
  } else {
    mediaEl.textContent = categoryEmoji(candidate.category);
  }

  const actions = [
    el("button", {
      type: "button",
      className: isA ? "btn btn-primary btn-win" : "btn btn-secondary btn-win",
      text: isA ? "Gana A" : "Gana B",
      onClick: () => (isA ? handleChooseA() : handleChooseB())
    }),
    el("button", {
      type: "button",
      className: "btn btn-tonal btn-sm",
      text: "Buscar",
      onClick: () => openSearchModal(candidate)
    })
  ];

  if (candidate.productUrl) {
    actions.push(
      el("a", {
        href: candidate.productUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "btn btn-outlined btn-sm",
        text: "Ver en tienda"
      })
    );
  }

  return el("article", { className: `gift-card ${isA ? "card-a" : "card-b"}` }, [
    el("div", { className: "card-top-row" }, [
      el("span", { className: "card-slot-label", text: `Opción ${slot}` }),
      el("div", { className: "card-top-meta" }, [
        el("span", { className: badgeClassFor(candidate.sourceKind), text: candidate.sourceLabel }),
        el("button", {
          type: "button",
          className: `fav-toggle ${fav ? "is-saved" : ""}`,
          "aria-label": fav ? "Quitar de favoritos" : "Guardar en favoritos",
          "aria-pressed": String(fav),
          text: fav ? "★" : "☆",
          onClick: () => toggleFavorite(candidate)
        })
      ])
    ]),
    el("div", { className: "card-media" }, [
      mediaEl,
      el("div", { className: "card-heading" }, [
        el("div", { className: "card-category", text: candidate.category || "General" }),
        el("h3", { className: "card-title", text: candidate.title })
      ])
    ]),
    el("p", { className: "card-reason", text: candidate.reason }),
    el("div", { className: "card-price-row" }, [
      el("span", { className: "card-price", text: price.main }),
      el("span", { className: "card-price-meta", text: price.meta })
    ]),
    candidate.tags && candidate.tags.length > 0
      ? el(
          "div",
          { className: "card-tags" },
          candidate.tags.slice(0, 5).map((t) => el("span", { className: "tag", text: t }))
        )
      : null,
    el("div", { className: "card-actions" }, actions)
  ]);
}

function renderDuel() {
  const container = $("duel-container");
  const controls = $("duel-controls");
  const lastDecision = $("last-decision");
  const d = state.duel;

  $("chip-round").textContent = `Ronda ${d.roundNumber}`;
  $("chip-remaining").textContent = `${d.queue.length} en cola`;
  $("chip-mode").textContent = state.surpriseMode
    ? "Sorpréndeme"
    : state.profile.occasion
      ? state.profile.occasion
      : "Según perfil";

  $("btn-undo").disabled = !(d.history && d.history.length > 0);
  lastDecision.textContent = d.lastDecisionSummary || "";

  container.replaceChildren();

  if (DuelEngine.hasActivePair(d)) {
    controls.hidden = false;
    const arena = el("div", { className: "duel-arena" }, [
      buildDuelCard(d.currentA, "A"),
      el("div", { className: "vs-divider", "aria-hidden": "true" }, [
        el("span", { className: "vs-badge", text: "VS" })
      ]),
      buildDuelCard(d.currentB, "B")
    ]);
    container.appendChild(arena);
    return;
  }

  if (DuelEngine.isFinished(d)) {
    controls.hidden = !(d.history && d.history.length > 0);
    $("btn-neither").hidden = true;
    const finalists = DuelEngine.getTopFinalists(d);

    if (!state.historyRecordedForRound && finalists.length > 0) {
      state.historyRecordedForRound = true;
      store
        .addHistoryEntry({
          winnerTitle: finalists[0].candidate.title,
          winnerId: finalists[0].candidate.id,
          wins: finalists[0].wins,
          mode: state.surpriseMode ? "Sorpréndeme" : "Perfil",
          top3: finalists.map((f) => ({ title: f.candidate.title, wins: f.wins }))
        })
        .then((nextHist) => {
          state.history = nextHist;
        });
    }

    const card = el("div", { className: "surface-card empty-state" }, [
      el("div", { className: "empty-emoji", text: "🏆" }),
      el("h2", { className: "section-title", text: "¡Duelo terminado!" }),
      el(
        "p",
        {
          className: "section-subtitle",
          text:
            finalists.length > 0
              ? "Estos son tus finalistas · Top 3 según tus elecciones."
              : "Descartaste todas las opciones. Reinicia o toca Sorpréndeme para otro duelo."
        }
      ),
      finalists.length > 0
        ? el(
            "div",
            { className: "podium-list" },
            finalists.map((entry, idx) =>
              el("div", { className: "podium-item" }, [
                el("div", { className: `medal medal-${idx + 1}`, text: String(idx + 1) }),
                el("div", { className: "podium-body" }, [
                  el("div", { className: "podium-title", text: entry.candidate.title }),
                  el("div", {
                    className: "podium-meta",
                    text: `${entry.wins} victoria${entry.wins === 1 ? "" : "s"} · ${entry.candidate.category}`
                  })
                ]),
                el("button", {
                  type: "button",
                  className: "btn btn-tonal btn-sm",
                  text: "Buscar",
                  onClick: () => openSearchModal(entry.candidate)
                })
              ])
            )
          )
        : null,
      el("div", { className: "duel-controls" }, [
        el("button", {
          type: "button",
          className: "btn btn-primary",
          text: "↻ Repetir duelo",
          onClick: handleRestart
        }),
        el("button", {
          type: "button",
          className: "btn btn-secondary",
          text: "🎲 Sorpréndeme",
          onClick: () => startNewDuel({ surpriseMode: true })
        })
      ])
    ]);
    container.appendChild(card);
    return;
  }

  $("btn-neither").hidden = false;
  controls.hidden = true;
  container.appendChild(
    el("div", { className: "surface-card empty-state" }, [
      el("div", { className: "empty-emoji", text: "🎁" }),
      el("h2", { className: "section-title", text: "Sin candidatos disponibles" }),
      el("p", {
        className: "section-subtitle",
        text: "Ajusta el presupuesto o las exclusiones en Perfil, o toca Sorpréndeme para explorar ideas variadas."
      }),
      el("button", {
        type: "button",
        className: "btn btn-primary",
        text: "🎲 Sorpréndeme",
        onClick: () => startNewDuel({ surpriseMode: true })
      })
    ])
  );
}

async function persistDuel() {
  await store.saveDuelState({
    surpriseMode: state.surpriseMode,
    duel: state.duel
  });
}

async function handleChooseA() {
  $("btn-neither").hidden = false;
  state.duel = DuelEngine.chooseA(state.duel);
  await persistDuel();
  renderDuel();
}

async function handleChooseB() {
  $("btn-neither").hidden = false;
  state.duel = DuelEngine.chooseB(state.duel);
  await persistDuel();
  renderDuel();
}

async function handleNeither() {
  state.duel = DuelEngine.chooseNeither(state.duel);
  await persistDuel();
  renderDuel();
}

async function handleUndo() {
  $("btn-neither").hidden = false;
  state.historyRecordedForRound = false;
  state.duel = DuelEngine.undo(state.duel);
  await persistDuel();
  renderDuel();
}

async function handleRestart() {
  $("btn-neither").hidden = false;
  state.historyRecordedForRound = false;
  state.duel = DuelEngine.restart(state.duel);
  await persistDuel();
  renderDuel();
  showToast("Duelo reiniciado");
}

async function startNewDuel({ surpriseMode = false } = {}) {
  state.surpriseMode = surpriseMode;
  state.historyRecordedForRound = false;
  $("btn-neither").hidden = false;

  const cachedMatching = surpriseMode
    ? state.cachedProducts
    : state.cachedProducts.filter((p) => matchesBudget(p, state.profile));
  const ideas = getLocalIdeaCandidates(state.profile, { surpriseMode });
  const combined = deduplicateCandidates([...cachedMatching, ...ideas]);

  state.duel = DuelEngine.start(combined);
  await persistDuel();
  renderDuel();
  switchTab("duel");
  showToast(surpriseMode ? "Modo Sorpréndeme iniciado" : "Duelo actualizado con tu perfil");
}

/* ==================== Perfil ==================== */

function renderSelectOptions(selectEl, options, placeholder, selectedValue) {
  selectEl.replaceChildren();
  selectEl.appendChild(el("option", { value: "", text: placeholder }));
  for (const opt of options) {
    const o = el("option", { value: opt, text: opt });
    if (opt === selectedValue) o.selected = true;
    selectEl.appendChild(o);
  }
}

function renderToggleChips(container, options, selectedList, onToggle, isExclusion = false) {
  container.replaceChildren();
  for (const opt of options) {
    const active = selectedList.includes(opt);
    container.appendChild(
      el("button", {
        type: "button",
        className: `toggle-chip ${isExclusion ? "is-exclusion" : ""}`,
        "aria-pressed": String(active),
        text: opt,
        onClick: () => onToggle(opt)
      })
    );
  }
}

function renderProfileForm() {
  const p = state.profile;
  $("pf-alias").value = p.localAlias || "";
  $("pf-exact-age").value = p.exactAge !== null && p.exactAge !== undefined ? String(p.exactAge) : "";
  $("pf-min").value = p.minBudgetMxn !== null && p.minBudgetMxn !== undefined ? String(p.minBudgetMxn) : "";
  $("pf-max").value = p.maxBudgetMxn !== null && p.maxBudgetMxn !== undefined ? String(p.maxBudgetMxn) : "";

  renderSelectOptions($("pf-gender"), PROFILE_OPTIONS.genders, "Sin especificar", p.genderOption);
  renderSelectOptions($("pf-age-range"), PROFILE_OPTIONS.ageRanges, "Sin especificar", p.ageRange);
  renderSelectOptions($("pf-occasion"), PROFILE_OPTIONS.occasions, "Cualquiera", p.occasion);

  renderToggleChips($("pf-interests"), PROFILE_OPTIONS.interests, p.interests || [], (opt) => {
    const set = new Set(state.profile.interests || []);
    set.has(opt) ? set.delete(opt) : set.add(opt);
    state.profile.interests = [...set];
    renderProfileForm();
  });

  renderToggleChips(
    $("pf-exclusions"),
    PROFILE_OPTIONS.exclusions,
    p.exclusions || [],
    (opt) => {
      const set = new Set(state.profile.exclusions || []);
      set.has(opt) ? set.delete(opt) : set.add(opt);
      state.profile.exclusions = [...set];
      renderProfileForm();
    },
    true
  );

  renderToggleChips($("pf-stores"), PROFILE_OPTIONS.stores, p.preferredStores || [], (opt) => {
    const set = new Set(state.profile.preferredStores || []);
    set.has(opt) ? set.delete(opt) : set.add(opt);
    state.profile.preferredStores = [...set];
    renderProfileForm();
  });

  const err = validateBudget(p);
  const errBox = $("profile-budget-error");
  errBox.hidden = !err;
  errBox.textContent = err || "";
}

function parseOptionalNumber(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

async function handleProfileSubmit(event) {
  event.preventDefault();
  const nextProfile = {
    ...state.profile,
    localAlias: $("pf-alias").value.trim(),
    genderOption: $("pf-gender").value,
    ageRange: $("pf-age-range").value,
    exactAge: $("pf-exact-age").value.trim() === "" ? null : Number($("pf-exact-age").value),
    occasion: $("pf-occasion").value,
    minBudgetMxn: parseOptionalNumber($("pf-min").value),
    maxBudgetMxn: parseOptionalNumber($("pf-max").value)
  };

  const err = validateBudget(nextProfile);
  const errBox = $("profile-budget-error");
  if (err) {
    errBox.textContent = err;
    errBox.hidden = false;
    return;
  }
  errBox.hidden = true;

  state.profile = nextProfile;
  await store.saveProfile(nextProfile);
  await startNewDuel({ surpriseMode: isProfileEmpty(nextProfile) });
}

/* ==================== Guardados / Caché / Historial ==================== */

function renderCandidateRow(item, { onRemove, removeLabel }) {
  const price = priceSummary(item);
  const actions = [
    el("button", {
      type: "button",
      className: "btn btn-tonal btn-sm",
      text: "Buscar",
      onClick: () => openSearchModal(item)
    })
  ];
  if (item.productUrl) {
    actions.push(
      el("a", {
        href: item.productUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "btn btn-outlined btn-sm",
        text: "Tienda"
      })
    );
  }
  if (onRemove) {
    actions.push(
      el("button", {
        type: "button",
        className: "btn btn-outlined btn-sm",
        text: removeLabel || "Quitar",
        onClick: onRemove
      })
    );
  }

  return el("div", { className: "list-item" }, [
    el("div", { className: "list-item-main" }, [
      el("div", { className: "list-item-title", text: item.title }),
      el("div", {
        className: "list-item-meta",
        text: `${item.sourceLabel} · ${price.main}${price.meta ? " · " + price.meta : ""}`
      })
    ]),
    el("div", { className: "list-item-actions" }, actions)
  ]);
}

async function renderSavedPanel() {
  const favBox = $("favorites-list");
  favBox.replaceChildren();
  if (state.favorites.length === 0) {
    favBox.appendChild(el("p", { className: "field-help", text: "Aún no guardas favoritos. Toca ★ en cualquier tarjeta del duelo." }));
  } else {
    for (const item of state.favorites) {
      favBox.appendChild(
        renderCandidateRow(item, {
          removeLabel: "Quitar",
          onRemove: async () => {
            state.favorites = await store.removeFavorite(item.id);
            renderSavedBadge();
            renderSavedPanel();
            renderDuel();
          }
        })
      );
    }
  }

  const query = $("cache-search").value.trim();
  const filterMode = $("cache-budget-filter").value;
  const profileFilter = filterMode === "budget" ? state.profile : null;
  const matches = await store.searchCachedProducts(query, profileFilter);
  const cacheBox = $("cache-list");
  cacheBox.replaceChildren();
  if (matches.length === 0) {
    cacheBox.appendChild(
      el("p", {
        className: "field-help",
        text:
          state.cachedProducts.length === 0
            ? "La caché persistente está vacía. Agrega regalos manuales desde Duelo o Fuentes."
            : "Ningún producto en caché coincide con tu búsqueda o filtro."
      })
    );
  } else {
    for (const item of matches) {
      cacheBox.appendChild(renderCandidateRow(item, {}));
    }
  }

  const histBox = $("history-list");
  histBox.replaceChildren();
  if (state.history.length === 0) {
    histBox.appendChild(el("p", { className: "field-help", text: "Aún no terminas ningún duelo en este dispositivo." }));
  } else {
    for (const entry of state.history) {
      const dateStr = new Intl.DateTimeFormat("es-MX", {
        dateStyle: "medium",
        timeStyle: "short"
      }).format(new Date(entry.createdAt || Date.now()));
      histBox.appendChild(
        el("div", { className: "list-item" }, [
          el("div", { className: "list-item-main" }, [
            el("div", { className: "list-item-title", text: `🏆 ${entry.winnerTitle}` }),
            el("div", {
              className: "list-item-meta",
              text: `${dateStr} · Modo ${entry.mode || "Sorpréndeme"} · ${entry.wins || 0} victorias`
            })
          ])
        ])
      );
    }
  }
}

/* ==================== Fuentes & Enlaces Externos ==================== */

function updateNetworkStatus() {
  const online = navigator.onLine !== false;
  const chip = $("network-status-chip");
  chip.textContent = state.offlineOnly
    ? "Modo offline forzado"
    : online
      ? "En línea"
      : "Sin conexión (PWA offline)";
  chip.className = state.offlineOnly || !online ? "chip is-primary" : "chip is-secondary";

  const offlineBtn = $("btn-offline-toggle");
  offlineBtn.setAttribute("aria-pressed", String(state.offlineOnly));
  offlineBtn.textContent = `Modo offline: ${state.offlineOnly ? "Activado" : "Desactivado"}`;
}

function buildStoreLinksInto(container, query) {
  container.replaceChildren();
  if (state.offlineOnly) {
    container.appendChild(
      el("div", {
        className: "notice-banner is-warn",
        text: "El modo offline local está activado. Desactívalo en Fuentes para abrir enlaces externos a tiendas MX."
      })
    );
    return;
  }
  const min = state.profile.minBudgetMxn;
  const max = state.profile.maxBudgetMxn;
  for (const s of STORE_META) {
    const href = buildExternalStoreSearchUrl(s.id, query, min, max);
    container.appendChild(
      el("a", {
        href,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "store-link-btn"
      }, [
        el("span", { text: `${s.icon} ${s.label}` }),
        el("span", { text: "Abrir ↗", className: "field-help" })
      ])
    );
  }
}

function renderSourcesPanel() {
  const status = getBackendStatus();
  const box = $("backend-status-box");
  box.textContent = `${status.label}: ${status.message}`;
  updateNetworkStatus();

  const queries = generateSuggestedGenericQueries(state.profile, state.surpriseMode);
  const qBox = $("suggested-queries");
  qBox.replaceChildren();
  const storeBox = $("sources-store-links");

  queries.forEach((q, idx) => {
    const chip = el("button", {
      type: "button",
      className: "toggle-chip",
      "aria-pressed": String(idx === 0),
      text: q,
      onClick: () => {
        for (const c of qBox.querySelectorAll(".toggle-chip")) c.setAttribute("aria-pressed", "false");
        chip.setAttribute("aria-pressed", "true");
        buildStoreLinksInto(storeBox, q);
      }
    });
    qBox.appendChild(chip);
  });
  buildStoreLinksInto(storeBox, queries[0] || "regalos originales");
}

function openSearchModal(candidate) {
  const query = candidate.searchQuery || candidate.title || "regalos originales";
  $("search-modal-title").textContent = `Buscar: ${candidate.title}`;
  $("search-modal-query").textContent = `Consulta genérica: "${query}"`;
  buildStoreLinksInto($("search-modal-links"), query);
  $("search-modal").showModal();
}

/* ==================== Alta Manual HTTPS ==================== */

async function handleManualSubmit(event, prefix, closeModal = false) {
  event.preventDefault();
  const errEl = $(`${prefix}-error`);
  const title = $(`${prefix}-title`).value.trim();
  const rawPrice = $(`${prefix}-price`).value.trim();
  const storeName = $(`${prefix}-store`).value.trim();
  const rawUrl = $(`${prefix}-url`).value.trim();
  const rawTags = $(`${prefix}-tags`).value.trim();
  const reason = $(`${prefix}-reason`).value.trim();

  if (!title) {
    errEl.textContent = "Escribe un título para el regalo.";
    errEl.hidden = false;
    return;
  }

  let productUrl = null;
  if (rawUrl) {
    const check = validateHttpsUrl(rawUrl);
    if (!check.valid) {
      errEl.textContent = check.reason;
      errEl.hidden = false;
      return;
    }
    productUrl = check.url;
  }

  let priceMxn = null;
  if (rawPrice) {
    const parsed = Number(rawPrice);
    if (!Number.isFinite(parsed) || parsed < 0) {
      errEl.textContent = "El precio MXN debe ser un número válido mayor o igual a 0.";
      errEl.hidden = false;
      return;
    }
    priceMxn = parsed;
  }

  errEl.hidden = true;
  const now = Date.now();
  const candidate = {
    id: `manual_${now}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    priceMxn,
    currency: "MXN",
    priceStatus: PriceStatus.TO_CONFIRM,
    priceCheckedAtMillis: priceMxn !== null ? now : null,
    storeName: storeName || null,
    productUrl,
    imageUrl: null,
    imageCacheAllowed: false,
    licenseAllowsPersistence: true,
    reason: reason || "Regalo agregado manualmente por ti.",
    sourceKind: SourceKind.MANUAL_ENTRY,
    sourceLabel: "Manual",
    searchQuery: title,
    tags: rawTags
      ? rawTags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10)
      : ["manual"],
    category: "General",
    createdAt: now
  };

  // Guardar en caché persistente ANTES de filtrar por presupuesto
  state.cachedProducts = await store.upsertCachedProducts([candidate]);

  // Solo inyectar al duelo activo si cabe en el presupuesto actual (o modo Sorpréndeme)
  if (state.surpriseMode || matchesBudget(candidate, state.profile)) {
    state.duel = DuelEngine.injectCandidate(state.duel, candidate);
    await persistDuel();
  }

  event.target.reset();
  if (closeModal) $("manual-modal").close();
  renderDuel();
  if (state.activeTab === "saved") renderSavedPanel();
  showToast(
    state.surpriseMode || matchesBudget(candidate, state.profile)
      ? "Regalo guardado e incluido en el duelo"
      : "Guardado en caché local (fuera del presupuesto actual)"
  );
}

/* ==================== Service Worker ==================== */

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch {
    // Registro silencioso: la app sigue funcionando sin SW si el navegador lo bloquea.
  }
}

/* ==================== Eventos e Inicialización ==================== */

function bindEvents() {
  for (const btn of document.querySelectorAll(".nav-item")) {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  }

  $("btn-theme").addEventListener("click", cycleTheme);
  $("btn-surprise").addEventListener("click", () => startNewDuel({ surpriseMode: true }));
  $("btn-restart").addEventListener("click", handleRestart);
  $("btn-neither").addEventListener("click", handleNeither);
  $("btn-undo").addEventListener("click", handleUndo);

  $("btn-open-manual").addEventListener("click", () => {
    $("manual-modal-error").hidden = true;
    $("manual-modal").showModal();
  });
  $("btn-close-manual").addEventListener("click", () => $("manual-modal").close());
  $("btn-cancel-manual").addEventListener("click", () => $("manual-modal").close());
  $("btn-close-search").addEventListener("click", () => $("search-modal").close());

  $("profile-form").addEventListener("submit", handleProfileSubmit);
  $("btn-profile-surprise").addEventListener("click", () => startNewDuel({ surpriseMode: true }));
  $("btn-profile-clear").addEventListener("click", async () => {
    state.profile = createEmptyProfile();
    await store.saveProfile(state.profile);
    renderProfileForm();
    showToast("Perfil limpiado");
  });

  $("manual-form-inline").addEventListener("submit", (e) => handleManualSubmit(e, "mf", false));
  $("manual-form-modal").addEventListener("submit", (e) => handleManualSubmit(e, "mm", true));

  $("cache-search").addEventListener("input", renderSavedPanel);
  $("cache-budget-filter").addEventListener("change", renderSavedPanel);
  $("btn-clear-history").addEventListener("click", async () => {
    await store.clearHistory();
    state.history = [];
    renderSavedPanel();
    showToast("Historial limpiado");
  });

  $("btn-offline-toggle").addEventListener("click", async () => {
    state.offlineOnly = !state.offlineOnly;
    await store.saveOfflineOnly(state.offlineOnly);
    updateNetworkStatus();
    renderSourcesPanel();
    showToast(state.offlineOnly ? "Modo offline activado" : "Modo offline desactivado");
  });

  $("btn-clear-all-data").addEventListener("click", async () => {
    if (!confirm("¿Borrar perfil, favoritos, caché e historial guardados localmente en este dispositivo?")) {
      return;
    }
    await store.clearAll();
    state.profile = createEmptyProfile();
    state.favorites = [];
    state.cachedProducts = [];
    state.history = [];
    state.offlineOnly = false;
    renderSavedBadge();
    renderProfileForm();
    await startNewDuel({ surpriseMode: true });
    showToast("Datos locales borrados");
  });

  window.addEventListener("online", updateNetworkStatus);
  window.addEventListener("offline", updateNetworkStatus);
}

async function init() {
  await store.init();
  const [profile, theme, offlineOnly, favorites, cachedProducts, history, savedDuel] = await Promise.all([
    store.getProfile(),
    store.getTheme(),
    store.getOfflineOnly(),
    store.getFavorites(),
    store.getAllCachedProducts(),
    store.getHistory(),
    store.getDuelState()
  ]);

  state.profile = profile;
  state.offlineOnly = offlineOnly;
  state.favorites = favorites;
  state.cachedProducts = cachedProducts;
  state.history = history;

  applyTheme(theme);
  bindEvents();
  renderProfileForm();
  renderSavedBadge();
  renderSourcesPanel();

  if (savedDuel && savedDuel.duel && (savedDuel.duel.initialPool || []).length > 0) {
    state.surpriseMode = Boolean(savedDuel.surpriseMode);
    state.duel = savedDuel.duel;
    renderDuel();
  } else {
    await startNewDuel({ surpriseMode: true });
  }

  registerServiceWorker();
}

init();
