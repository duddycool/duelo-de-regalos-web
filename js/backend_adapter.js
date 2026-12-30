/**
 * Adaptador opcional para backend HTTPS de catálogo automático.
 *
 * DESACTIVADO POR DEFECTO en el sitio público.
 * - NO expone ningún endpoint real.
 * - NO contiene ni pide claves API al usuario en el navegador.
 * - El catálogo real embebido permanece desactivado hasta que exista un servidor seguro
 *   propio (Cloudflare Workers o servidor local aislado en desarrollo) con cuota global 200/mes.
 */

import {
  SourceKind,
  PriceStatus,
  normalizeHttpsOrNull
} from "./domain.js";

export const BACKEND_CONTRACT_CONFIG = Object.freeze({
  enabled: false,
  endpointPath: "/shopping/search",
  monthlyGlobalLimit: 200,
  locale: Object.freeze({
    gl: "mx",
    hl: "es",
    currency: "MXN"
  })
});

export function getBackendStatus() {
  if (!BACKEND_CONTRACT_CONFIG.enabled) {
    return {
      status: "disabled",
      configured: false,
      label: "Catálogo automático desactivado",
      message:
        "El catálogo real embebido está desactivado en este sitio público hasta que exista un servidor HTTPS seguro propio. Las ideas locales y los enlaces externos a tiendas MX funcionan al 100%."
    };
  }
  return {
    status: "enabled",
    configured: true,
    label: "Backend HTTPS activo",
    message: "Conectado mediante contrato proxy HTTPS."
  };
}

/**
 * Normaliza un resultado del contrato backend hacia GiftCandidate.
 * Valida URL HTTPS, marca fecha de precio y respeta `imageCacheAllowed` (false por defecto).
 */
export function normalizeBackendProduct(raw, checkedAtMillis = Date.now()) {
  if (!raw || typeof raw !== "object" || !String(raw.title || "").trim()) {
    return null;
  }
  const safeUrl = normalizeHttpsOrNull(raw.product_url || raw.link);
  const safeImage = raw.image_allowed === true ? normalizeHttpsOrNull(raw.thumbnail || raw.image_url) : null;
  const priceNum = Number(raw.price_mxn);
  const hasPrice = Number.isFinite(priceNum) && priceNum >= 0;

  return {
    id: String(raw.id || `be_${Math.abs(hashText(raw.title + (safeUrl || "")))}`),
    title: String(raw.title).trim().slice(0, 180),
    priceMxn: hasPrice ? priceNum : null,
    currency: "MXN",
    priceStatus: hasPrice ? PriceStatus.VERIFIED_MXN : PriceStatus.TO_CONFIRM,
    priceCheckedAtMillis: hasPrice ? checkedAtMillis : null,
    storeName: raw.store ? String(raw.store).trim().slice(0, 80) : null,
    productUrl: safeUrl,
    imageUrl: safeImage,
    imageCacheAllowed: Boolean(raw.image_allowed === true && safeImage),
    licenseAllowsPersistence: raw.license_allows_persistence !== false,
    reason: raw.reason ? String(raw.reason).trim().slice(0, 220) : "Resultado verificado por servidor seguro.",
    sourceKind: SourceKind.BACKEND_VERIFIED,
    sourceLabel: "Servidor verificado",
    searchQuery: String(raw.title).trim(),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String).slice(0, 12) : [],
    category: raw.category ? String(raw.category).trim() : "General",
    createdAt: checkedAtMillis
  };
}

function hashText(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return h;
}

/**
 * Ejecuta una consulta al backend HTTPS opcional únicamente si está habilitado
 * explícitamente en tiempo de despliegue. En la versión pública siempre devuelve DISABLED.
 */
export async function fetchFromOptionalBackend(_params, _options = {}) {
  return {
    ok: false,
    code: "BACKEND_DISABLED",
    candidates: [],
    message: getBackendStatus().message
  };
}
