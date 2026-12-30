#!/usr/bin/env python3
"""Servidor proxy HTTPS/local de referencia para Duelo de Regalos (AISLADO, NO PUBLICAR DIRECTO).

Características de seguridad:
- Secreto únicamente en variable de entorno `CATALOG_API_KEY` (jamás en código ni logs).
- Validación estricta de parámetros (`q`, `gl=mx`, `hl=es`, `currency=MXN`, `min_price`, `max_price`).
- CORS allowlist explícita (`ALLOWED_ORIGINS`), nunca `*` con credenciales.
- Cuota GLOBAL atómica en SQLite: máximo 200 intentos/mes (`BEGIN IMMEDIATE`).
- Cuenta cada intento real al proveedor upstream (incluyendo errores) y NO realiza reintentos.
- Rate limit por IP en ventana deslizante.
- Caché autorizada de respuestas (TTL 24h) consultada ANTES de consumir cuota.
- `MOCK_MODE=1` por defecto para pruebas locales sin clave real ni llamadas externas.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, List, Optional, Tuple

MONTHLY_GLOBAL_LIMIT = 200
CACHE_TTL_SECONDS = 24 * 3600
RATE_LIMIT_MAX_REQUESTS = 10
RATE_LIMIT_WINDOW_SECONDS = 60
MAX_QUERY_LEN = 120
SAFE_QUERY_RE = re.compile(r"^[\w\s\-.,áéíóúüñÁÉÍÓÚÜÑ]+$")


def redact_secret(text: str, secret: str) -> str:
    if not text:
        return ""
    out = str(text)
    if secret and len(secret) >= 4:
        out = out.replace(secret, "[REDACTED]")
    out = re.sub(r"api_key=[^&\s]+", "api_key=[REDACTED]", out, flags=re.IGNORECASE)
    return out


def current_year_month(now_ts: Optional[float] = None) -> str:
    dt = datetime.fromtimestamp(now_ts if now_ts is not None else time.time(), tz=timezone.utc)
    return dt.strftime("%Y-%m")


def validate_search_params(query_dict: Dict[str, List[str]]) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    raw_q = (query_dict.get("q") or [""])[0].strip()
    if not raw_q:
        return None, "Parámetro 'q' obligatorio."
    if len(raw_q) > MAX_QUERY_LEN:
        return None, f"Parámetro 'q' excede {MAX_QUERY_LEN} caracteres."
    if not SAFE_QUERY_RE.match(raw_q):
        return None, "Parámetro 'q' contiene caracteres no permitidos."

    gl = (query_dict.get("gl") or ["mx"])[0].lower().strip()
    hl = (query_dict.get("hl") or ["es"])[0].lower().strip()
    currency = (query_dict.get("currency") or ["MXN"])[0].upper().strip()
    if gl != "mx" or hl != "es" or currency != "MXN":
        return None, "Solo se admite locale mx / es / MXN."

    min_price: Optional[int] = None
    max_price: Optional[int] = None

    raw_min = (query_dict.get("min_price") or [""])[0].strip()
    if raw_min:
        if not raw_min.isdigit():
            return None, "min_price debe ser un entero >= 0."
        min_price = int(raw_min)

    raw_max = (query_dict.get("max_price") or [""])[0].strip()
    if raw_max:
        if not raw_max.isdigit():
            return None, "max_price debe ser un entero >= 0."
        max_price = int(raw_max)

    if min_price is not None and max_price is not None and min_price > max_price:
        return None, "min_price no puede ser mayor que max_price."

    return {
        "q": raw_q,
        "gl": gl,
        "hl": hl,
        "currency": currency,
        "min_price": min_price,
        "max_price": max_price,
    }, None


def build_cache_key(params: Dict[str, Any]) -> str:
    q_norm = re.sub(r"\s+", " ", params["q"].strip().lower())
    min_p = str(params["min_price"]) if params["min_price"] is not None else "any"
    max_p = str(params["max_price"]) if params["max_price"] is not None else "any"
    return f"mx|es|{q_norm}|{min_p}|{max_p}"


class AtomicQuotaAndCacheStore:
    """Almacén SQLite con reserva atómica de cuota global mensual (200/mes) y caché autorizada."""

    def __init__(self, db_path: str, monthly_limit: int = MONTHLY_GLOBAL_LIMIT) -> None:
        self.db_path = db_path
        self.monthly_limit = monthly_limit
        self._lock = threading.Lock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=10.0, isolation_level=None)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        return conn

    def _init_db(self) -> None:
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS global_quota (
                        year_month TEXT PRIMARY KEY,
                        attempts_used INTEGER NOT NULL DEFAULT 0
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS authorized_cache (
                        cache_key TEXT PRIMARY KEY,
                        payload_json TEXT NOT NULL,
                        stored_at INTEGER NOT NULL,
                        expires_at INTEGER NOT NULL
                    )
                    """
                )
            finally:
                conn.close()

    def get_cached(self, cache_key: str, now_ts: Optional[float] = None) -> Optional[Dict[str, Any]]:
        ts = int(now_ts if now_ts is not None else time.time())
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT payload_json, expires_at FROM authorized_cache WHERE cache_key = ?",
                    (cache_key,),
                ).fetchone()
                if not row:
                    return None
                payload_json, expires_at = row
                if ts >= int(expires_at):
                    conn.execute("DELETE FROM authorized_cache WHERE cache_key = ?", (cache_key,))
                    return None
                return json.loads(payload_json)
            finally:
                conn.close()

    def put_cache(self, cache_key: str, payload: Dict[str, Any], ttl_seconds: int = CACHE_TTL_SECONDS, now_ts: Optional[float] = None) -> None:
        ts = int(now_ts if now_ts is not None else time.time())
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO authorized_cache (cache_key, payload_json, stored_at, expires_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(cache_key) DO UPDATE SET
                        payload_json = excluded.payload_json,
                        stored_at = excluded.stored_at,
                        expires_at = excluded.expires_at
                    """,
                    (cache_key, json.dumps(payload, ensure_ascii=False), ts, ts + ttl_seconds),
                )
            finally:
                conn.close()

    def try_consume_quota_atomic(self, year_month: Optional[str] = None) -> Tuple[bool, int]:
        ym = year_month or current_year_month()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                row = conn.execute(
                    "SELECT attempts_used FROM global_quota WHERE year_month = ?",
                    (ym,),
                ).fetchone()
                used = int(row[0]) if row else 0
                if used >= self.monthly_limit:
                    conn.execute("COMMIT")
                    return False, used
                new_used = used + 1
                conn.execute(
                    """
                    INSERT INTO global_quota (year_month, attempts_used)
                    VALUES (?, ?)
                    ON CONFLICT(year_month) DO UPDATE SET attempts_used = excluded.attempts_used
                    """,
                    (ym, new_used),
                )
                conn.execute("COMMIT")
                return True, new_used
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                raise
            finally:
                conn.close()

    def get_quota_used(self, year_month: Optional[str] = None) -> int:
        ym = year_month or current_year_month()
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT attempts_used FROM global_quota WHERE year_month = ?",
                    (ym,),
                ).fetchone()
                return int(row[0]) if row else 0
            finally:
                conn.close()


class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int = RATE_LIMIT_MAX_REQUESTS, window_seconds: int = RATE_LIMIT_WINDOW_SECONDS) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: Dict[str, List[float]] = {}
        self._lock = threading.Lock()

    def allow(self, client_key: str, now_ts: Optional[float] = None) -> bool:
        ts = now_ts if now_ts is not None else time.time()
        cutoff = ts - self.window_seconds
        with self._lock:
            recent = [t for t in self._hits.get(client_key, []) if t > cutoff]
            if len(recent) >= self.max_requests:
                self._hits[client_key] = recent
                return False
            recent.append(ts)
            self._hits[client_key] = recent
            return True


def mock_upstream_fetcher(params: Dict[str, Any], _api_key: str) -> Dict[str, Any]:
    """Respuesta fixture local para pruebas sin red ni clave real."""
    q = params["q"]
    now_iso = datetime.now(tz=timezone.utc).isoformat()
    return {
        "source": "mock_fixture",
        "mock": True,
        "checked_at": now_iso,
        "shopping_results": [
            {
                "id": "mock_1",
                "title": f"Fixture: {q} (opción práctica)",
                "price_mxn": 499,
                "currency": "MXN",
                "store": "Tienda de prueba (Mock)",
                "product_url": "https://example.com/mock-regalo-1",
                "image_allowed": False,
                "license_allows_persistence": True,
                "tags": ["mock", "prueba"],
            }
        ],
    }


def real_upstream_fetcher(params: Dict[str, Any], api_key: str) -> Dict[str, Any]:
    """Llamada única SIN reintentos al proveedor externo HTTPS (solo se usa si MOCK_MODE=0 y existe clave)."""
    if not api_key:
        raise RuntimeError("CATALOG_API_KEY no configurada en el servidor.")
    qs = urllib.parse.urlencode({
        "engine": "google_shopping",
        "google_domain": "google.com.mx",
        "gl": "mx",
        "hl": "es",
        "q": params["q"],
        "api_key": api_key,
    })
    url = f"https://serpapi.com/search.json?{qs}"
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=8.0) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw)


class CatalogProxyService:
    def __init__(
        self,
        store: AtomicQuotaAndCacheStore,
        rate_limiter: SlidingWindowRateLimiter,
        allowed_origins: List[str],
        api_key: str = "",
        mock_mode: bool = True,
        upstream_fetcher: Optional[Callable[[Dict[str, Any], str], Dict[str, Any]]] = None,
    ) -> None:
        self.store = store
        self.rate_limiter = rate_limiter
        self.allowed_origins = [o.strip().rstrip("/") for o in allowed_origins if o.strip()]
        self.api_key = api_key
        self.mock_mode = mock_mode
        self.upstream_fetcher = upstream_fetcher or (mock_upstream_fetcher if mock_mode else real_upstream_fetcher)

    def cors_headers_for(self, origin: Optional[str]) -> Dict[str, str]:
        if not origin:
            return {}
        clean = origin.strip().rstrip("/")
        if clean in self.allowed_origins:
            return {
                "Access-Control-Allow-Origin": clean,
                "Vary": "Origin",
                "Access-Control-Allow-Methods": "GET, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type",
            }
        return {}

    def is_origin_allowed(self, origin: Optional[str]) -> bool:
        if not origin:
            return True
        return origin.strip().rstrip("/") in self.allowed_origins

    def handle_search(self, query_dict: Dict[str, List[str]], client_ip: str, origin: Optional[str]) -> Tuple[int, Dict[str, Any], Dict[str, str]]:
        cors = self.cors_headers_for(origin)
        if origin and not self.is_origin_allowed(origin):
            return 403, {"error": "ORIGIN_NOT_ALLOWED", "message": "Origen no autorizado."}, {}

        if not self.rate_limiter.allow(client_ip):
            return 429, {"error": "RATE_LIMITED", "message": "Demasiadas solicitudes. Intenta más tarde."}, cors

        params, err = validate_search_params(query_dict)
        if err or params is None:
            return 400, {"error": "INVALID_PARAMS", "message": err or "Parámetros inválidos."}, cors

        cache_key = build_cache_key(params)
        cached = self.store.get_cached(cache_key)
        if cached is not None:
            return 200, {
                **cached,
                "from_cache": True,
                "quota": {
                    "used": self.store.get_quota_used(),
                    "limit": self.store.monthly_limit,
                },
            }, cors

        allowed, used = self.store.try_consume_quota_atomic()
        if not allowed:
            return 429, {
                "error": "GLOBAL_QUOTA_EXCEEDED",
                "message": "Se alcanzó el límite global mensual de 200 intentos.",
                "quota": {"used": used, "limit": self.store.monthly_limit},
            }, cors

        try:
            # Una sola llamada upstream, SIN reintentos automáticos.
            payload = self.upstream_fetcher(params, self.api_key)
        except Exception as exc:
            safe_msg = redact_secret(str(exc), self.api_key)
            return 502, {
                "error": "UPSTREAM_ERROR",
                "message": "Error al consultar el proveedor externo (sin reintentos).",
                "detail": safe_msg[:180],
                "quota": {"used": used, "limit": self.store.monthly_limit},
            }, cors

        self.store.put_cache(cache_key, payload)
        return 200, {
            **payload,
            "from_cache": False,
            "quota": {"used": used, "limit": self.store.monthly_limit},
        }, cors


def make_handler(service: CatalogProxyService):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            # Nunca registrar query strings ni claves en logs.
            return

        def _send_json(self, status: int, body: Dict[str, Any], headers: Dict[str, str]) -> None:
            raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in headers.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(raw)

        def do_OPTIONS(self) -> None:
            origin = self.headers.get("Origin")
            if origin and not service.is_origin_allowed(origin):
                self._send_json(403, {"error": "ORIGIN_NOT_ALLOWED"}, {})
                return
            self.send_response(204)
            for k, v in service.cors_headers_for(origin).items():
                self.send_header(k, v)
            self.end_headers()

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            origin = self.headers.get("Origin")
            if parsed.path == "/health":
                self._send_json(200, {
                    "ok": True,
                    "mock_mode": service.mock_mode,
                    "quota_used": service.store.get_quota_used(),
                    "quota_limit": service.store.monthly_limit,
                }, service.cors_headers_for(origin))
                return
            if parsed.path != "/shopping/search":
                self._send_json(404, {"error": "NOT_FOUND"}, service.cors_headers_for(origin))
                return
            qs = urllib.parse.parse_qs(parsed.query)
            status, body, headers = service.handle_search(qs, self.client_address[0], origin)
            self._send_json(status, body, headers)

    return Handler


def main() -> None:
    host = os.environ.get("BIND_HOST", "127.0.0.1")
    port = int(os.environ.get("BIND_PORT", "8787"))
    db_path = os.environ.get("QUOTA_DB_PATH", "backend/data/quota_cache.db")
    os.makedirs(os.path.dirname(db_path) or ".", exist_ok=True)
    origins = [o for o in os.environ.get("ALLOWED_ORIGINS", "http://127.0.0.1:8080,http://localhost:8080").split(",") if o.strip()]
    api_key = os.environ.get("CATALOG_API_KEY", "")
    mock_mode = os.environ.get("MOCK_MODE", "1") != "0"

    service = CatalogProxyService(
        store=AtomicQuotaAndCacheStore(db_path),
        rate_limiter=SlidingWindowRateLimiter(),
        allowed_origins=origins,
        api_key=api_key,
        mock_mode=mock_mode,
    )
    server = ThreadingHTTPServer((host, port), make_handler(service))
    print(f"Duelo de Regalos local backend listening on http://{host}:{port} (mock_mode={mock_mode})")
    server.serve_forever()


if __name__ == "__main__":
    main()
