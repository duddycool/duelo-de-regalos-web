# Duelo de Regalos — Web / PWA

Aplicación web instalable (**PWA**) en **español de México (`es-MX`)** para elegir regalos mediante duelos rápidos de dos tarjetas (**A vs B**). Proyecto personal y no comercial: **sin registro, sin publicidad, sin enlaces afiliados, sin compras/créditos, sin analytics, sin cookies de terceros y sin IA en tiempo de ejecución**.

> **Estado del catálogo automático:** El catálogo real embebido está **desactivado por defecto** hasta que exista un servidor HTTPS seguro propio. El sitio público funciona completo sin backend usando el catálogo local de 36 ideas (sin precios ni stock inventados), alta manual HTTPS y enlaces externos visibles a **Google Shopping MX**, **Amazon México** y **Mercado Libre México**.

---

## Español (MX)

### Características
- **Diseño adaptable y accesible**: paleta blanco cálido, naranja vivo y verde lima accesible, **modo oscuro opcional** (Sistema / Claro / Oscuro), navegación inferior en móvil y riel lateral en escritorio, objetivos táctiles de `48px` o más.
- **Perfil opcional y modo Sorpréndeme**: alias local, identidad/género sin estereotipos, rango de edad o edad exacta (solo local), gustos, exclusiones, ocasión, presupuesto MXN y tiendas preferidas. Funciona al 100% con el perfil vacío.
- **Duelo A vs B**: acciones **Gana A**, **Gana B**, **Ninguno**, **Deshacer** (historial completo), **Favoritos**, **Ganador y Finalistas · Top 3**, **Reiniciar** e **historial local** con deduplicación por ID, URL canónica y título normalizado.
- **Catálogo local sin invenciones**: 36 ideas diversas con tags y sugerencias deterministas, **sin precios, stock, tiendas ni imágenes inventadas**.
- **Enlaces externos seguros y no afiliados**: búsquedas en Google Shopping MX, Amazon México y Mercado Libre México abiertas únicamente cuando el usuario hace clic.
- **Alta manual HTTPS y caché persistente**: `IndexedDB` con respaldo en `LocalStorage`. Conserva todos los productos permitidos (**incluso fuera del presupuesto actual**) y permite búsqueda local por similitud de tags/texto antes de filtrar por MXN. Registra la fecha de consulta del precio (`Precio consultado el...`).
- **PWA instalable offline**: `manifest.webmanifest` y `sw.js` con `scope` relativo (`./`), compatible con subrutas de **GitHub Pages**. El Service Worker cachea **únicamente assets estáticos públicos** (jamás respuestas de API ni secretos).
- **Cero dependencias externas en runtime**: HTML, CSS y JavaScript (ES Modules) puros.

### Ejecución local
```bash
# Desde la raíz del repositorio (Python 3 incluido en macOS/Linux):
python3 -m http.server 8080 --bind 127.0.0.1
```
Abre `http://127.0.0.1:8080/` en tu navegador. Para probar la suite de frontend abre `http://127.0.0.1:8080/tests/frontend_tests.html`.

### Pruebas reproducibles
```bash
# Auditoría PWA/seguridad/fugas + pruebas del backend de referencia (mock/cuota 200 atómica/CORS/errores):
python3 -m unittest discover -s tests -p "test_*.py" -v
```
Las pruebas funcionales de dominio, almacenamiento y UI modular se ejecutan abriendo `tests/frontend_tests.html` desde el servidor local.

### Despliegue estático (GitHub Pages)
1. Sube el contenido del repositorio tras la revisión de seguridad.
2. En **Settings → Pages**, selecciona la rama principal y la carpeta raíz (`/`).
3. Gracias a las rutas y `scope` relativos (`./`), la PWA funciona en `https://<usuario>.github.io/<repositorio>/`.
4. No se requiere backend, billing ni variables de entorno para el sitio público base.

### Backend opcional (NO provisionado ni activo)
En `backend/` se incluye una **implementación separada de referencia** (NO desplegada):
- `backend/local_server.py`: servidor Python aislado para pruebas locales (bind `127.0.0.1`, `MOCK_MODE=1` por defecto, SQLite con cuota **global atómica de 200 intentos/mes**, rate limit por IP, CORS allowlist, caché autorizada, cero reintentos y redacción de claves).
- `backend/worker.js` + `backend/wrangler.toml.example`: plantilla de referencia para **Cloudflare Workers + Durable Object**.

Consulta [docs/BACKEND_CONTRACT.md](docs/BACKEND_CONTRACT.md) y [docs/SECURITY.md](docs/SECURITY.md).

### Límites y no monetización
- Proyecto estrictamente personal y no comercial: **no incluye checkout, pagos, suscripciones, créditos adicionales ni enlaces de afiliado**.
- Los precios manuales se muestran como *«Precio por confirmar»* con su fecha.
- El sitio público no solicita ni almacena claves API del usuario.

### Licencia
Licencia **por definir** antes de la publicación del repositorio.

---

## English

**Duelo de Regalos** is a personal, non-commercial, installable **Progressive Web App (PWA)** in Mexican Spanish (`es-MX`) for deciding gifts through quick head-to-head **A vs B** duels. **No sign-up, no ads, no affiliate links, no checkout/credits, no analytics, no third-party cookies, and no runtime AI.**

> **Automatic catalog status:** Embedded live product catalog is **disabled by default** until a secure HTTPS proxy server exists. The public static site works completely offline/without a backend using 36 local gift ideas (no invented prices or stock), manual HTTPS entries, and visible non-affiliated links to **Google Shopping MX**, **Amazon México**, and **Mercado Libre México**.

### Features
- Responsive mobile & desktop layout (bottom nav / side rail), warm white + vivid orange + accessible lime palette, optional dark mode (System / Light / Dark), `>= 48px` touch targets.
- Optional recipient profile (local-only alias, inclusive gender options, age range / exact age, interests, exclusions, occasion, MXN budget, preferred MX stores) + one-tap **Sorpréndeme** mode with no profile required.
- Deterministic duel engine: **Gana A**, **Gana B**, **Ninguno**, full **Undo**, **Favorites**, **Winner & Top 3**, **Restart**, local **history**, and deduplication (ID, canonical URL, normalized title).
- Persistent local cache (`IndexedDB` with `LocalStorage` fallback) that keeps products **even outside the current budget**, supports tag/text similarity search before MXN filtering, and tracks price check dates.
- Installable offline PWA using relative `scope`/`start_url` (`./`) compatible with **GitHub Pages subpaths**. The Service Worker caches **only public static app assets** (never API responses or secrets).
- Zero runtime dependencies (pure HTML/CSS/ES Modules).

### Local Run & Tests
```bash
# Serve locally (Python 3 stdlib):
python3 -m http.server 8080 --bind 127.0.0.1

# Run backend mock/quota/security & project leak-audit tests:
python3 -m unittest discover -s tests -p "test_*.py" -v
```
Open `http://127.0.0.1:8080/tests/frontend_tests.html` in a browser to execute the live ES-module frontend test suite.

### Static Deployment (GitHub Pages)
Publish the reviewed repository root directly via GitHub Pages. No build step, backend, or billing is required for the base public PWA.

### Optional Backend Reference
See `backend/` (`local_server.py` for isolated local development, `worker.js` for Cloudflare Workers + Durable Object) and [docs/BACKEND_CONTRACT.md](docs/BACKEND_CONTRACT.md) / [docs/SECURITY.md](docs/SECURITY.md). Nothing is provisioned, deployed, or enabled by default.

### License
**TBD** prior to public release.
