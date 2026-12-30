# Seguridad y Privacidad / Security & Privacy

## Garantías de la aplicación web pública
- **Privacidad por diseño**: alias local, identidad/género y edad exacta del perfil permanecen únicamente en el navegador (`IndexedDB` / `LocalStorage`). Las búsquedas externas usan solo términos genéricos.
- **Sin rastreo**: cero analytics, cero telemetría, cero cookies de terceros, cero fuentes/scripts CDN externos.
- **Content Security Policy (CSP)**: `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`.
- **Validación estricta de enlaces**: el alta manual y el adaptador opcional aceptan únicamente URLs `https://` válidas y rechazan `http://`, `javascript:` o credenciales embebidas.
- **Enlaces externos no afiliados**: los botones hacia Google Shopping MX, Amazon México y Mercado Libre México usan `rel="noopener noreferrer"` y no incluyen parámetros de afiliación.
- **Service Worker acotado**: `sw.js` cachea únicamente la lista explícita de assets estáticos públicos con rutas relativas (`./`). Nunca cachea respuestas de `/shopping/`, `/api/`, otros orígenes ni secretos.
- **Sin exposición de credenciales**: la interfaz web no solicita, no recibe ni almacena claves API ni endpoints privados.
- **Imágenes responsables**: solo se renderizan imágenes HTTPS cuando la fuente lo permite explícitamente (`imageCacheAllowed === true`), con fallback limpio a ícono de categoría.

## Auditoría previa a publicación
El script `tests/test_project_audit.py` verifica automáticamente que no existan:
- Rutas locales de usuario
- Correos electrónicos personales
- Claves privadas o tokens/API keys
- Parámetros de afiliación
- Dependencias runtime externas
- Assets faltantes en `manifest.webmanifest` o `sw.js`

## No monetización
Proyecto personal y no comercial: sin checkout, compras, suscripciones ni créditos adicionales.
