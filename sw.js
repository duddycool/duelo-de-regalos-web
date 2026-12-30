/* Service Worker de Duelo de Regalos
 * Cachea ÚNICAMENTE assets estáticos públicos de la aplicación.
 * NUNCA cachea respuestas de API, endpoints de backend, datos de usuario ni secretos.
 * Usa rutas relativas para funcionar tanto en localhost como en subrutas de GitHub Pages.
 */

const CACHE_NAME = "duelo-regalos-static-v2";
const PUBLIC_STATIC_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/domain.js",
  "./js/catalog.js",
  "./js/storage.js",
  "./js/backend_adapter.js",
  "./js/app.js",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

const PUBLIC_ASSET_SET = new Set(
  PUBLIC_STATIC_ASSETS.map((asset) => new URL(asset, self.registration.scope).pathname)
);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PUBLIC_STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("duelo-regalos-static-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Solo cachear peticiones al mismo origen dentro de la lista explícita de assets públicos.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/shopping/") || url.pathname.includes("/api/")) return;

  // Navegación offline: devolver index.html desde caché si existe.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  if (!PUBLIC_ASSET_SET.has(url.pathname)) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
