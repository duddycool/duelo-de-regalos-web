/**
 * Referencia de Cloudflare Workers + Durable Object para Duelo de Regalos.
 * PLANTILLA DE REFERENCIA — NO DESPLEGADA NI PROVISIONADA.
 *
 * Garantías:
 * - `env.CATALOG_API_KEY` vive únicamente como Secret del Worker (jamás en cliente ni logs).
 * - Cuota GLOBAL atómica de 200 intentos/mes usando un único Durable Object (`QuotaCoordinator`).
 * - Rate limit básico por IP dentro del coordinador.
 * - Caché autorizada en Cache API (TTL 24h) consultada antes de consumir cuota.
 * - CORS allowlist explícita (`env.ALLOWED_ORIGINS`).
 * - Sin reintentos automáticos y sin loggear claves ni query strings.
 */

const MONTHLY_GLOBAL_LIMIT = 200;
const CACHE_TTL_SECONDS = 86400;
const SAFE_QUERY_RE = /^[\w\s\-.,áéíóúüñÁÉÍÓÚÜÑ]+$/u;

function yearMonthNow() {
  return new Date().toISOString().slice(0, 7);
}

function corsHeaders(origin, allowedRaw) {
  if (!origin) return {};
  const allowed = String(allowedRaw || "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const clean = origin.trim().replace(/\/+$/, "");
  if (!allowed.includes(clean)) return null;
  return {
    "Access-Control-Allow-Origin": clean,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin, env.ALLOWED_ORIGINS);
    if (origin && cors === null) {
      return jsonResponse({ error: "ORIGIN_NOT_ALLOWED" }, 403);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors || {} });
    }
    if (request.method !== "GET" || url.pathname !== "/shopping/search") {
      return jsonResponse({ error: "NOT_FOUND" }, 404, cors || {});
    }

    const q = (url.searchParams.get("q") || "").trim();
    if (!q || q.length > 120 || !SAFE_QUERY_RE.test(q)) {
      return jsonResponse({ error: "INVALID_PARAMS" }, 400, cors || {});
    }

    const cacheKey = new Request(`https://cache.internal/mx/es/${encodeURIComponent(q.toLowerCase())}`);
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) {
      const payload = await cached.json();
      return jsonResponse({ ...payload, from_cache: true }, 200, cors || {});
    }

    // Reserva atómica de cuota global mensual (200/mes) + rate limit por IP.
    const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const id = env.QUOTA_COORDINATOR.idFromName("global");
    const stub = env.QUOTA_COORDINATOR.get(id);
    const reserveResp = await stub.fetch("https://quota.internal/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yearMonth: yearMonthNow(), clientIp })
    });
    const reserveData = await reserveResp.json();
    if (!reserveResp.ok) {
      return jsonResponse(reserveData, reserveResp.status, cors || {});
    }

    if (!env.CATALOG_API_KEY) {
      return jsonResponse({ error: "SERVER_NOT_CONFIGURED" }, 503, cors || {});
    }

    try {
      const upstreamUrl = new URL("https://serpapi.com/search.json");
      upstreamUrl.searchParams.set("engine", "google_shopping");
      upstreamUrl.searchParams.set("google_domain", "google.com.mx");
      upstreamUrl.searchParams.set("gl", "mx");
      upstreamUrl.searchParams.set("hl", "es");
      upstreamUrl.searchParams.set("q", q);
      upstreamUrl.searchParams.set("api_key", env.CATALOG_API_KEY);

      // Una sola llamada, sin reintentos automáticos.
      const upstream = await fetch(upstreamUrl.toString(), { redirect: "manual" });
      if (!upstream.ok) {
        return jsonResponse({ error: "UPSTREAM_ERROR", status: upstream.status }, 502, cors || {});
      }
      const data = await upstream.json();
      const body = { shopping_results: data.shopping_results || [], from_cache: false };
      ctx.waitUntil(
        cache.put(
          cacheKey,
          new Response(JSON.stringify(body), {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}`
            }
          })
        )
      );
      return jsonResponse(body, 200, cors || {});
    } catch {
      // Nunca loggear la URL ni la clave.
      return jsonResponse({ error: "UPSTREAM_ERROR" }, 502, cors || {});
    }
  }
};

export class QuotaCoordinator {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const { yearMonth, clientIp } = await request.json();
    const now = Date.now();
    const rateKey = `rate:${clientIp}`;
    const hits = ((await this.state.storage.get(rateKey)) || []).filter((t) => now - t < 60_000);
    if (hits.length >= 10) {
      return jsonResponse({ error: "RATE_LIMITED" }, 429);
    }
    hits.push(now);
    await this.state.storage.put(rateKey, hits);

    const quotaKey = `quota:${yearMonth}`;
    const used = Number((await this.state.storage.get(quotaKey)) || 0);
    if (used >= MONTHLY_GLOBAL_LIMIT) {
      return jsonResponse({ error: "GLOBAL_QUOTA_EXCEEDED", used, limit: MONTHLY_GLOBAL_LIMIT }, 429);
    }
    await this.state.storage.put(quotaKey, used + 1);
    return jsonResponse({ ok: true, used: used + 1, limit: MONTHLY_GLOBAL_LIMIT }, 200);
  }
}
