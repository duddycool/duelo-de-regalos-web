/**
 * Duelo de Regalos — Dominio puro determinista (sin dependencias externas, sin IA en runtime).
 * Garantía de privacidad: alias local, género y edad exacta NUNCA se incluyen en consultas externas.
 */

export const SourceKind = Object.freeze({
  LOCAL_IDEA: "LOCAL_IDEA",
  MANUAL_ENTRY: "MANUAL_ENTRY",
  BACKEND_VERIFIED: "BACKEND_VERIFIED",
  JSON_IMPORTED: "JSON_IMPORTED"
});

export const PriceStatus = Object.freeze({
  NONE_IDEA: "NONE_IDEA",
  TO_CONFIRM: "TO_CONFIRM",
  VERIFIED_MXN: "VERIFIED_MXN"
});

export const ExternalStore = Object.freeze({
  GOOGLE_SHOPPING_MX: "GOOGLE_SHOPPING_MX",
  AMAZON_MX: "AMAZON_MX",
  MERCADO_LIBRE_MX: "MERCADO_LIBRE_MX"
});

export const PROFILE_OPTIONS = Object.freeze({
  genders: [
    "Prefiero no especificar",
    "Sin etiqueta / Neutro",
    "Mujer",
    "Hombre",
    "No binario"
  ],
  ageRanges: [
    "Infancia (0-11)",
    "Adolescencia (12-17)",
    "Joven (18-29)",
    "Adulto (30-54)",
    "Mayor (55+)"
  ],
  interests: [
    "Café y té",
    "Cocina",
    "Música",
    "Lectura",
    "Tecnología",
    "Deporte",
    "Arte y dibujo",
    "Plantas",
    "Bienestar",
    "Viajes",
    "Juegos de mesa",
    "Cine y series",
    "Mascotas",
    "Diseño y hogar"
  ],
  exclusions: [
    "Dulces",
    "Alcohol",
    "Ropa",
    "Perfumes",
    "Electrónicos",
    "Peluches",
    "Velas",
    "Decoración frágil"
  ],
  occasions: [
    "Cumpleaños",
    "Intercambio",
    "Aniversario",
    "Navidad / Posadas",
    "Graduación",
    "Agradecimiento",
    "Sin motivo especial"
  ],
  stores: [
    "Google Shopping MX",
    "Amazon México",
    "Mercado Libre México"
  ]
});

const TRACKING_PARAM_PREFIXES = ["utm_", "fbclid", "gclid", "ref", "tag", "srsltid"];

/** Normaliza texto: sin acentos, minúsculas, alfanumérico simple. */
export function normalizeText(input) {
  return String(input || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Valida estrictamente enlaces HTTPS con dominio válido. */
export function validateHttpsUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { valid: false, reason: "El enlace está vacío." };
  }
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    return { valid: false, reason: "El enlace contiene espacios o caracteres inválidos." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: "Formato de enlace inválido." };
  }
  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "Solo se permiten enlaces seguros que inicien con https://." };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".") || host.startsWith(".") || host.endsWith(".")) {
    return { valid: false, reason: "El enlace debe tener un dominio válido (ej. https://tienda.com.mx)." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: "El enlace no debe incluir credenciales." };
  }
  return { valid: true, url: parsed.toString() };
}

export function normalizeHttpsOrNull(rawUrl) {
  if (!rawUrl) return null;
  const res = validateHttpsUrl(rawUrl);
  return res.valid ? res.url : null;
}

/** URL canónica sin parámetros de rastreo/afiliación. */
export function canonicalUrl(rawUrl) {
  const valid = normalizeHttpsOrNull(rawUrl);
  if (!valid) return null;
  try {
    const u = new URL(valid);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    const kept = [];
    for (const [k, v] of u.searchParams.entries()) {
      const lower = k.toLowerCase();
      if (lower && !TRACKING_PARAM_PREFIXES.some((p) => lower.startsWith(p))) {
        kept.push([k, v]);
      }
    }
    kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const qs = kept.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    return qs ? `https://${host}${path}?${qs}` : `https://${host}${path}`;
  } catch {
    return valid;
  }
}

export function sourcePriority(kind) {
  switch (kind) {
    case SourceKind.BACKEND_VERIFIED: return 4;
    case SourceKind.MANUAL_ENTRY: return 3;
    case SourceKind.JSON_IMPORTED: return 2;
    case SourceKind.LOCAL_IDEA: return 1;
    default: return 0;
  }
}

/** Deduplicación por ID, URL canónica y título normalizado, conservando mayor prioridad de fuente. */
export function deduplicateCandidates(candidates) {
  const list = Array.isArray(candidates) ? candidates : [];
  const prioritized = [...list].sort((a, b) => sourcePriority(b.sourceKind) - sourcePriority(a.sourceKind));
  const seenIds = new Set();
  const seenUrls = new Set();
  const seenTitles = new Set();
  const chosenIds = new Set();
  const winnerById = new Map();

  for (const item of prioritized) {
    if (!item || !item.id) continue;
    const idKey = String(item.id).trim().toLowerCase();
    const urlKey = canonicalUrl(item.productUrl);
    const titleKey = normalizeText(item.title);

    if (seenIds.has(idKey)) continue;
    if (urlKey && seenUrls.has(urlKey)) continue;
    if (titleKey && seenTitles.has(titleKey)) continue;

    seenIds.add(idKey);
    if (urlKey) seenUrls.add(urlKey);
    if (titleKey) seenTitles.add(titleKey);
    chosenIds.add(item.id);
    winnerById.set(item.id, item);
  }

  const out = [];
  const emitted = new Set();
  for (const orig of list) {
    if (orig && chosenIds.has(orig.id) && !emitted.has(orig.id)) {
      emitted.add(orig.id);
      out.push(winnerById.get(orig.id));
    }
  }
  return out;
}

export function matchesAnyExclusion(candidate, exclusions) {
  if (!Array.isArray(exclusions) || exclusions.length === 0) return false;
  const haystack = normalizeText(
    [
      candidate.title,
      candidate.reason,
      candidate.category,
      ...(Array.isArray(candidate.tags) ? candidate.tags : [])
    ].filter(Boolean).join(" ")
  );
  return exclusions
    .map((e) => normalizeText(e))
    .filter(Boolean)
    .some((ex) => haystack.includes(ex));
}

export function createEmptyProfile() {
  return {
    localAlias: "",
    genderOption: "",
    ageRange: "",
    exactAge: null,
    interests: [],
    exclusions: [],
    occasion: "",
    minBudgetMxn: null,
    maxBudgetMxn: null,
    preferredStores: []
  };
}

export function isProfileEmpty(profile) {
  if (!profile) return true;
  return (
    !String(profile.localAlias || "").trim() &&
    !String(profile.genderOption || "").trim() &&
    !String(profile.ageRange || "").trim() &&
    (profile.exactAge === null || profile.exactAge === undefined || profile.exactAge === "") &&
    (!profile.interests || profile.interests.length === 0) &&
    (!profile.exclusions || profile.exclusions.length === 0) &&
    !String(profile.occasion || "").trim() &&
    (profile.minBudgetMxn === null || profile.minBudgetMxn === undefined) &&
    (profile.maxBudgetMxn === null || profile.maxBudgetMxn === undefined) &&
    (!profile.preferredStores || profile.preferredStores.length === 0)
  );
}

export function validateBudget(profile) {
  const min = profile?.minBudgetMxn;
  const max = profile?.maxBudgetMxn;
  if (min !== null && min !== undefined && (Number.isNaN(min) || min < 0)) {
    return "El presupuesto mínimo no puede ser negativo.";
  }
  if (max !== null && max !== undefined && (Number.isNaN(max) || max < 0)) {
    return "El presupuesto máximo no puede ser negativo.";
  }
  if (min !== null && min !== undefined && max !== null && max !== undefined && min > max) {
    return "El mínimo MXN debe ser menor o igual al máximo MXN.";
  }
  return null;
}

export function matchesBudget(candidate, profile) {
  const price = candidate?.priceMxn;
  if (price === null || price === undefined) return true;
  const min = profile?.minBudgetMxn;
  const max = profile?.maxBudgetMxn;
  if (min !== null && min !== undefined && price < min) return false;
  if (max !== null && max !== undefined && price > max) return false;
  return true;
}

export function resolveAgeRangeLocally(profile) {
  if (profile?.ageRange && String(profile.ageRange).trim()) return profile.ageRange;
  const age = Number(profile?.exactAge);
  if (!Number.isFinite(age) || profile?.exactAge === null || profile?.exactAge === "") return "";
  if (age <= 11) return "Infancia (0-11)";
  if (age <= 17) return "Adolescencia (12-17)";
  if (age <= 29) return "Joven (18-29)";
  if (age <= 54) return "Adulto (30-54)";
  return "Mayor (55+)";
}

function ageRangeToGenericHint(ageRange) {
  const norm = normalizeText(ageRange);
  if (norm.includes("infancia")) return "didactico creativo";
  if (norm.includes("adolescencia")) return "creativo musica juegos";
  if (norm.includes("joven")) return "tecnologia viajes cafe";
  if (norm.includes("adulto")) return "hogar cocina bienestar";
  if (norm.includes("mayor")) return "lectura bienestar hogar";
  return null;
}

function interestToGenericProductQuery(interest) {
  const norm = normalizeText(interest);
  if (norm.includes("cafe") || norm.includes("te")) return "accesorios cafe prensa francesa molino";
  if (norm.includes("cocina")) return "utensilios cocina madera hierro fundido";
  if (norm.includes("musica")) return "audifonos bocina portatil musica";
  if (norm.includes("lectura") || norm.includes("libro")) return "lampara lectura accesorios libros";
  if (norm.includes("tecnolog")) return "gadgets accesorios tecnologia usb c";
  if (norm.includes("deporte")) return "termo accesorios deporte ejercicio";
  if (norm.includes("arte") || norm.includes("dibujo")) return "kit acuarelas dibujo creatividad";
  if (norm.includes("planta")) return "maceta autorriego kit plantas interior";
  if (norm.includes("bienestar")) return "manta difusor bienestar descanso";
  if (norm.includes("viaje")) return "organizadores maleta accesorios viaje";
  if (norm.includes("juego")) return "juegos de mesa modernos espanol";
  if (norm.includes("cine") || norm.includes("serie")) return "lampara ambiente accesorios cine casa";
  if (norm.includes("mascota")) return "juguetes interactivos mascotas";
  if (norm.includes("diseno") || norm.includes("hogar")) return "organizador diseno hogar minimalista";
  return `regalo ${interest}`;
}

/** Construye consultas genéricas sin datos personales (alias, género ni edad exacta). */
export function generateSuggestedGenericQueries(profile, surpriseMode = false) {
  if (surpriseMode) {
    return [
      "regalos originales practicos",
      "regalo cafe prensa francesa",
      "juego de mesa moderno espanol",
      "termo acero inoxidable doble pared"
    ];
  }
  const interests = (profile?.interests || []).map((i) => String(i).trim()).filter(Boolean);
  const rawOccasion = String(profile?.occasion || "").trim();
  const occasion = rawOccasion && rawOccasion.toLowerCase() !== "sin motivo especial" ? rawOccasion : "";
  const queries = [];

  if (interests.length > 0) {
    const primary = ["regalo", ...interests.slice(0, 2)];
    if (occasion) primary.push(occasion);
    queries.push(primary.join(" ").replace(/\s+/g, " ").trim());
    for (const interest of interests.slice(0, 3)) {
      const mapped = interestToGenericProductQuery(interest);
      if (!queries.includes(mapped)) queries.push(mapped);
    }
  } else if (occasion) {
    queries.push(`regalo ${occasion} original`);
    const hint = ageRangeToGenericHint(resolveAgeRangeLocally(profile));
    if (hint) queries.push(`regalo ${hint} ${occasion}`);
  } else {
    const hint = ageRangeToGenericHint(resolveAgeRangeLocally(profile));
    queries.push(hint ? `regalo ${hint} original` : "regalos originales");
  }

  return [...new Set(queries)];
}

/** Enlaces externos visibles y NO afiliados a tiendas MX, abiertos solo por el usuario. */
export function buildExternalStoreSearchUrl(store, query, minBudgetMxn = null, maxBudgetMxn = null) {
  const cleanQuery = String(query || "").trim() || "regalos originales";
  const encoded = encodeURIComponent(cleanQuery);
  const hasMin = minBudgetMxn !== null && minBudgetMxn !== undefined && Number.isFinite(Number(minBudgetMxn));
  const hasMax = maxBudgetMxn !== null && maxBudgetMxn !== undefined && Number.isFinite(Number(maxBudgetMxn));
  const minVal = hasMin ? Math.max(0, Math.floor(Number(minBudgetMxn))) : null;
  const maxVal = hasMax ? Math.max(0, Math.floor(Number(maxBudgetMxn))) : null;

  switch (store) {
    case ExternalStore.GOOGLE_SHOPPING_MX: {
      const base = `https://www.google.com/search?tbm=shop&hl=es-419&gl=mx&q=${encoded}`;
      const tbs = [];
      if (minVal !== null) tbs.push(`ppr_min:${minVal}`);
      if (maxVal !== null) tbs.push(`ppr_max:${maxVal}`);
      return tbs.length ? `${base}&tbs=mr:1,price:1,${tbs.join(",")}` : base;
    }
    case ExternalStore.AMAZON_MX: {
      const base = `https://www.amazon.com.mx/s?k=${encoded}`;
      if (minVal !== null || maxVal !== null) {
        const lo = minVal !== null ? minVal * 100 : "";
        const hi = maxVal !== null ? maxVal * 100 : "";
        return `${base}&rh=p_36%3A${lo}-${hi}`;
      }
      return base;
    }
    case ExternalStore.MERCADO_LIBRE_MX: {
      const slug = normalizeText(cleanQuery).replace(/\s+/g, "-") || "regalos";
      let priceFilter = "";
      if (minVal !== null && maxVal !== null) priceFilter = `_PriceRange_${minVal}MXN-${maxVal}MXN`;
      else if (minVal !== null) priceFilter = `_PriceRange_${minVal}MXN-0MXN`;
      else if (maxVal !== null) priceFilter = `_PriceRange_0MXN-${maxVal}MXN`;
      return `https://listado.mercadolibre.com.mx/${slug}${priceFilter}`;
    }
    default:
      return `https://www.google.com/search?tbm=shop&hl=es-419&gl=mx&q=${encoded}`;
  }
}

export function formatPriceMxn(priceMxn, currency = "MXN") {
  if (priceMxn === null || priceMxn === undefined || !Number.isFinite(Number(priceMxn))) {
    return null;
  }
  const num = Number(priceMxn);
  const formatted = new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2
  }).format(num);
  return `$${formatted} ${currency || "MXN"}`;
}

export function formatPriceCheckedLabel(timestampMs) {
  if (!timestampMs || !Number.isFinite(Number(timestampMs))) return null;
  const date = new Date(Number(timestampMs));
  const label = new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(date);
  return `Precio consultado el ${label}`;
}

/** Búsqueda local por similitud de tags y texto (sin red ni IA). */
export function similaritySearch(items, queryText, profile = null) {
  const tokens = normalizeText(queryText).split(" ").filter((t) => t.length >= 2);
  const scored = (Array.isArray(items) ? items : []).map((item) => {
    const titleNorm = normalizeText(item.title);
    const catNorm = normalizeText(item.category);
    const tagsNorm = normalizeText((item.tags || []).join(" "));
    const reasonNorm = normalizeText(item.reason);
    const full = `${titleNorm} ${catNorm} ${tagsNorm} ${reasonNorm}`;

    let score = 0;
    if (tokens.length === 0) {
      score = 1;
    } else {
      const phrase = tokens.join(" ");
      if (full.includes(phrase)) score += 6;
      for (const tok of tokens) {
        if (titleNorm.includes(tok)) score += 4;
        if (tagsNorm.includes(tok)) score += 3;
        if (catNorm.includes(tok)) score += 2;
        if (reasonNorm.includes(tok)) score += 1;
      }
    }
    return { item, score };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .filter((entry) => !profile || matchesBudget(entry.item, profile))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

/* =========================
 * Motor determinista de Duelo
 * ========================= */

function snapshotFrom(state) {
  return {
    currentA: state.currentA,
    currentB: state.currentB,
    queue: [...state.queue],
    discardedIds: [...state.discardedIds],
    winCounts: { ...state.winCounts },
    lastWonOrder: { ...state.lastWonOrder },
    roundNumber: state.roundNumber,
    decisionCounter: state.decisionCounter,
    lastDecisionSummary: state.lastDecisionSummary
  };
}

export const DuelEngine = {
  start(rawCandidates) {
    const unique = deduplicateCandidates(rawCandidates);
    const catalog = {};
    for (const c of unique) catalog[c.id] = c;

    return {
      currentA: unique[0] || null,
      currentB: unique[1] || null,
      queue: unique.length > 2 ? unique.slice(2) : [],
      discardedIds: [],
      winCounts: {},
      lastWonOrder: {},
      candidateCatalog: catalog,
      history: [],
      roundNumber: 1,
      decisionCounter: 0,
      lastDecisionSummary: null,
      initialPool: unique
    };
  },

  chooseA(state) {
    if (!state.currentA || !state.currentB) return state;
    const snap = snapshotFrom(state);
    const nextCounter = state.decisionCounter + 1;
    const a = state.currentA;
    const b = state.currentB;
    const nextChallenger = state.queue[0] || null;
    const nextQueue = nextChallenger ? state.queue.slice(1) : [];

    return {
      ...state,
      currentA: a,
      currentB: nextChallenger,
      queue: nextQueue,
      discardedIds: [...new Set([...state.discardedIds, b.id])],
      winCounts: { ...state.winCounts, [a.id]: (state.winCounts[a.id] || 0) + 1 },
      lastWonOrder: { ...state.lastWonOrder, [a.id]: nextCounter },
      history: [...state.history, snap],
      roundNumber: state.roundNumber + 1,
      decisionCounter: nextCounter,
      lastDecisionSummary: `Ganó "${a.title}"`
    };
  },

  chooseB(state) {
    if (!state.currentA || !state.currentB) return state;
    const snap = snapshotFrom(state);
    const nextCounter = state.decisionCounter + 1;
    const a = state.currentA;
    const b = state.currentB;
    const nextChallenger = state.queue[0] || null;
    const nextQueue = nextChallenger ? state.queue.slice(1) : [];

    return {
      ...state,
      currentA: nextChallenger,
      currentB: b,
      queue: nextQueue,
      discardedIds: [...new Set([...state.discardedIds, a.id])],
      winCounts: { ...state.winCounts, [b.id]: (state.winCounts[b.id] || 0) + 1 },
      lastWonOrder: { ...state.lastWonOrder, [b.id]: nextCounter },
      history: [...state.history, snap],
      roundNumber: state.roundNumber + 1,
      decisionCounter: nextCounter,
      lastDecisionSummary: `Ganó "${b.title}"`
    };
  },

  chooseNeither(state) {
    if (!state.currentA || !state.currentB) return state;
    const snap = snapshotFrom(state);
    const nextCounter = state.decisionCounter + 1;
    const nextA = state.queue[0] || null;
    const nextB = state.queue[1] || null;
    const nextQueue = state.queue.length > 2 ? state.queue.slice(2) : [];

    return {
      ...state,
      currentA: nextA,
      currentB: nextB,
      queue: nextQueue,
      discardedIds: [...new Set([...state.discardedIds, state.currentA.id, state.currentB.id])],
      history: [...state.history, snap],
      roundNumber: state.roundNumber + 1,
      decisionCounter: nextCounter,
      lastDecisionSummary: "Ambos descartados"
    };
  },

  undo(state) {
    if (!state.history || state.history.length === 0) return state;
    const prev = state.history[state.history.length - 1];
    return {
      ...state,
      currentA: prev.currentA,
      currentB: prev.currentB,
      queue: [...prev.queue],
      discardedIds: [...prev.discardedIds],
      winCounts: { ...prev.winCounts },
      lastWonOrder: { ...prev.lastWonOrder },
      history: state.history.slice(0, -1),
      roundNumber: prev.roundNumber,
      decisionCounter: prev.decisionCounter,
      lastDecisionSummary: "Última jugada deshecha"
    };
  },

  restart(state, newPool = null) {
    return DuelEngine.start(newPool || state.initialPool || []);
  },

  injectCandidate(state, newCandidate) {
    const combined = [...(state.initialPool || []), newCandidate];
    const deduped = deduplicateCandidates(combined);
    if (deduped.length === (state.initialPool || []).length) {
      return state;
    }
    const updatedCatalog = { ...state.candidateCatalog, [newCandidate.id]: newCandidate };
    const updatedInitial = [...(state.initialPool || []), newCandidate];

    if (!state.currentA) {
      return { ...state, currentA: newCandidate, candidateCatalog: updatedCatalog, initialPool: updatedInitial };
    }
    if (!state.currentB) {
      return { ...state, currentB: newCandidate, candidateCatalog: updatedCatalog, initialPool: updatedInitial };
    }
    return {
      ...state,
      queue: [newCandidate, ...state.queue],
      candidateCatalog: updatedCatalog,
      initialPool: updatedInitial
    };
  },

  getTopFinalists(state) {
    const ranked = Object.entries(state.winCounts || {})
      .filter(([, wins]) => wins > 0)
      .map(([id, wins]) => {
        const candidate = state.candidateCatalog?.[id];
        if (!candidate) return null;
        return {
          candidate,
          wins,
          lastWonOrder: state.lastWonOrder?.[id] || 0
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.wins - a.wins || b.lastWonOrder - a.lastWonOrder)
      .slice(0, 3);

    if (ranked.length > 0) return ranked;

    const lone = state.currentA || state.currentB;
    if (lone && !(state.currentA && state.currentB)) {
      return [{ candidate: lone, wins: 0, lastWonOrder: 0 }];
    }
    return [];
  },

  hasActivePair(state) {
    return Boolean(state?.currentA && state?.currentB);
  },

  isFinished(state) {
    return (state?.initialPool?.length || 0) > 0 && !DuelEngine.hasActivePair(state);
  }
};
