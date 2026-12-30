# Contrato de Backend HTTPS Opcional / Optional HTTPS Backend Contract

El sitio web público de **Duelo de Regalos** funciona al 100% **sin backend**. El adaptador `js/backend_adapter.js` está **desactivado por defecto** (`enabled: false`), no expone ningún endpoint ni clave, y nunca pide credenciales al usuario.

Si en el futuro se decide habilitar un catálogo automático de productos reales, debe implementarse exclusivamente mediante un servidor HTTPS propio y seguro.

## 1. Endpoint y parámetros permitidos

```http
GET /shopping/search?q=<consulta_generica>&gl=mx&hl=es&currency=MXN&min_price=<int>&max_price=<int>
```

- `q`: obligatorio, 1–120 caracteres, solo términos genéricos (sin alias, género ni edad exacta).
- `gl`: `mx`
- `hl`: `es`
- `currency`: `MXN`
- `min_price`, `max_price`: enteros opcionales `>= 0`, con `min_price <= max_price`.

## 2. Garantías obligatorias del servidor
1. **Secreto solo en servidor**: `CATALOG_API_KEY` vive únicamente en variables de entorno / Secrets del hosting.
2. **Cuota GLOBAL atómica**: máximo **200 intentos/mes** compartidos entre todos los usuarios.
   - En `backend/local_server.py`: transacción SQLite `BEGIN IMMEDIATE`.
   - En `backend/worker.js`: Cloudflare **Durable Object** único (`QuotaCoordinator`).
3. **Conteo sin reintentos**: cada intento externo cuenta (incluyendo errores HTTP o timeouts), con **0 reintentos automáticos**.
4. **Caché autorizada previa**: respuestas cacheadas (TTL 24h) se sirven **antes** de consumir cuota.
5. **Rate limit por IP**: ventana deslizante (ej. 10 req/min por IP).
6. **CORS allowlist**: únicamente orígenes HTTPS explícitos en `ALLOWED_ORIGINS` (sin `*`).
7. **Sin logs de clave**: jamás imprimir `api_key`, cabeceras de autorización ni query strings con secretos.

## 3. Opciones de referencia incluidas (NO desplegadas)

- **Cloudflare Workers + Durable Object**: `backend/worker.js` + `backend/wrangler.toml.example`.
- **Servidor local aislado (desarrollo en equipo propio)**: `backend/local_server.py` + `backend/.env.example`.
  - Arranca en `127.0.0.1:8787` con `MOCK_MODE=1` por defecto.
  - No abrir puertos al exterior ni exponer túneles públicos.

## 4. Formato de respuesta esperado

```json
{
  "from_cache": false,
  "quota": { "used": 1, "limit": 200 },
  "shopping_results": [
    {
      "id": "item_1",
      "title": "Nombre del producto",
      "price_mxn": 499,
      "currency": "MXN",
      "store": "Tienda MX",
      "product_url": "https://tienda.example/producto",
      "image_allowed": false,
      "license_allows_persistence": true,
      "tags": ["categoria", "uso"]
    }
  ]
}
```
