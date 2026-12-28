# Auditoría del portfolio

Plantilla inspeccionada: `0e96988` de [3d-portfolio](https://github.com/Naresh-Khatri/3d-portfolio/tree/0e96988) (Next.js App Router, React, Chibi3D, Three.js y Socket.IO). Los nombres de archivos de la primera tabla corresponden a esa revisión, no al árbol actual.

## Funcionalidades originales

| Funcionalidad | Implementación original | Decisión | Justificación |
|---|---|---|---|
| Teclado 3D, pulsaciones, contador y calidad adaptativa | `components/keyboard/keyboard-scene.tsx`, `scene.ts`, `counter-model.ts`, `adaptive-graphics.ts`, GLB locales | Rediseñar | La topología CSS 3D conserva interacción espacial, estado durante el scroll y navegación por destinos. Los nodos son enlaces reales; se elimina la carga de WebGL y el teclado ajeno. |
| Sonido de las teclas | `use-keyboard-sounds.ts`, MP3 locales | Eliminar | No aporta información que no entregue ya el estado visual y semántico del mapa. |
| Menú, menú radial y navegación contextual | `components/header/`, `components/radial-menu/` | Sustituir | El mapa ofrece un índice persistente, sin interceptar el menú contextual del navegador. La cabecera conserva accesos directos. |
| Scroll, preloader, partículas, cursor y revelado | `smooth-scroll.tsx`, `reveal-animations.tsx`, `preloader/`, `Particles.tsx`, `app-overlays.tsx` | Rediseñar | Se conserva el feedback de desplazamiento y de ruta activa. Scroll nativo, transición de profundidad y trazado que respetan la preferencia de movimiento. Sin bloqueo de carga. |
| Claro y oscuro | `providers.tsx`, `theme-provider.tsx`, `theme/funny-theme-toggle.tsx` | Mantener y rediseñar | `next-themes`, preferencia inicial del sistema, persistencia y paletas diseñadas también para el grafo y panel privado. |
| Catálogo y detalle de proyectos | `sections/projects.tsx`, `data/projects.tsx`, capturas | Mantener y reescribir | Fichas ampliables con problema, decisiones, flujo, tecnologías, estado, código y capturas propias. |
| Experiencia, habilidades y contacto | `sections/experience.tsx`, `skills.tsx`, `contact.tsx`, `ContactForm.tsx`, `app/api/send/route.ts` | Mantener y reescribir | Evidencia propia, explorador por bloques y Resend configurable. No se presentan datos de la plantilla ni se simula el envío. |
| Presencia y lista de usuarios | `contexts/socketio.tsx`, `realtime/online-users.tsx` | Eliminar | El servidor Socket.IO no está incluido. Mostrar presencia no aporta evidencia del trabajo y exigiría compartir identificadores y datos de dispositivo. |
| Cursores remotos y seguimiento | `contexts/cursor-positions.tsx`, `realtime/remote-cursors.tsx` | Eliminar | Transmitir coordenadas de visitantes queda fuera del propósito del portfolio. No sustituir por seguimiento local. |
| Chat, reacciones, respuestas, edición de perfil | `components/realtime/`, `contexts/socketio.tsx` | Eliminar | Requiere servidor, moderación, retención y control de abuso propios. Los canales de contacto sí tienen un responsable y finalidad. |
| Multiplayer, Zombie Survival y rankings | `game/engine/`, `game/game-overlay.tsx`, `contexts/game-context.tsx`, `game/leaderboard.tsx` | Eliminar | El multijugador está ligado a partidas y salas del juego retirado; no queda gameplay ni rankings. |
| Easter eggs, gato, promo y detector de DevTools | `easter-eggs.tsx`, `nyan-cat.tsx`, `promo-toast.tsx`, `hooks/use-devtools-open.tsx` | Eliminar | Altera la lectura o promociona servicios no relacionados; no hace falta observar DevTools. |
| Blog, CV, 404 animado, `llms.txt` y metadatos de plantilla | `app/blogs/`, `app/resume/`, `app/not-found.tsx`, `app/llms.txt/`, `app/sitemap.ts` | Sustituir o eliminar | Sin publicaciones o CV verificado, no se mantienen rutas con datos ajenos. El 404, el favicon, los metadatos y `robots.txt` se adaptan. |
| Telemetría de instalaciones, Umami y GA | `analytics.tsx`, `app/api/collect/route.ts`, `lib/umami.ts`, `app/layout.tsx` | Sustituir | Se elimina el beacon de clonaciones y todo analytics de terceros. Solo se usa telemetría propia con retención y lectura privada. |

## Inventario estático de conexiones

| Dominio | Endpoint / recurso | Función y disparador | Datos | Origen | Necesidad / decisión |
|---|---|---|---|---|---|
| `nareshkhatri.dev` | `/api/collect` | Beacon al renderizar un clon fuera del dominio original | Hostname del despliegue; metadatos normales de conexión | Navegador | Eliminar |
| `umami.nareshkhatri.dev` o `UMAMI_DOMAIN` | Script y `/api/send` | Carga de analítica; el colector original podía reenviar el hostname | Host, ruta y eventos según configuración original | Navegador/servidor | Eliminar |
| Dominios de Google Analytics/Tag Manager | Script GA y colectores GA | Analítica original si estaba configurada | Identificadores y eventos de GA | Navegador | Eliminar |
| `fonts.googleapis.com`, `fonts.gstatic.com` | `next/font/google` | Descarga de fuentes al compilar original | Consulta de familia y metadatos de descarga | Build | Eliminar; fuentes de sistema |
| `cdn.jsdelivr.net`, `cdn.simpleicons.org` | Iconos de habilidades | Carga de recursos declarados en la plantilla | Rutas de imágenes | Navegador | Eliminar; SVG locales o embebidos |
| `api.dicebear.com` | `/9.x/lorelei/svg` | Avatar de presencia original | Semilla | Navegador | Eliminar |
| Host configurado por `NEXT_PUBLIC_WS_URL` | Socket.IO, WebSocket o polling | Presencia, cursor, chat y juego | Sesión, tipo de dispositivo, mensajes, coordenadas y estado | Navegador | Eliminar |
| `api.github.com` | `/repos/{owner}/{repo}` | Contador de estrellas original | Identificador del repositorio | Servidor | Eliminar del runtime; la API se usó localmente para investigar fuentes públicas |
| Host del portfolio | `/_next/static/`, `/proyectos/*.webp`, `/icon.svg` | Código, estilos e imágenes de fichas | Solicitudes de recursos | Navegador | Mantener autoalojado |
| Host del portfolio | `/api/interactions` | Registro de navegación e interacciones | IP observada por el servidor, hora, ruta y valores permitidos; UA y origen de referencia | Navegador → servidor | Mantener, sin terceros |
| Host del portfolio | `/api/send` | Contacto, solo al enviar | Nombre, correo y mensaje | Navegador → servidor | Mantener, exige configuración |
| `api.resend.com` | `/emails` | Entrega posterior a un envío válido | Destinatario fijo, remitente configurado, respuesta, nombre y mensaje | Servidor | Mantener solo si se habilita el formulario |
| `github.com`, `www.linkedin.com` | Perfil y repositorios | Enlaces, solo al seguirlos | Metadatos de navegación del destino; enlaces con `noreferrer` | Navegador | Mantener como enlaces, no como recursos embebidos |
| `www.credly.com`, `credentials.offsec.com`, `certs.zeropointsecurity.co.uk`, `www.credential.net`, `assets.tryhackme.com` | Insignias y certificados | Solo al seguir un enlace | Metadatos de navegación del destino | Navegador | Mantener como enlaces |
| `registry.npmjs.org` | Paquetes fijados por `package-lock.json` | `npm ci` | Nombres, versiones y metadatos de descarga | Instalación/build | Mantener; no se consulta al servir visitas |
| `telemetry.nextjs.org` | Telemetría del CLI | Next.js podía emitirla en comandos del original | Métricas del CLI | Desarrollo/build | Desactivada en compilación y arranque propios |
| GitHub Actions | No hay workflow activo en la plantilla inspeccionada ni en esta adaptación | No aplica | No aplica | CI/CD | No hay despliegue automático ni publicación a Pages |

La referencia se analizó aparte; sus dependencias Spline, WASM y fuentes externas no se incorporaron. La investigación local (buscadores, GitHub y emisores) está separada del tráfico de producción. Las imágenes de proyecto se descargaron manualmente antes de optimizarlas y se sirven desde el propio sitio. El proxy TLS y el proveedor de infraestructura pueden generar tráfico operativo (DNS, certificados y gestión) fuera del runtime de la aplicación.

## Comprobación dinámica

Chromium con la compilación de producción, en escritorio (1440 × 1000), tableta (820 × 1180) y móvil (390 × 844 y 320 × 690). El recorrido por secciones y fichas, el cambio de tema, la privacidad y el acceso administrativo no produjeron peticiones HTTP(S) a terceros ni errores de página. Se observaron 52 respuestas 204 del colector en ese recorrido. En una prueba separada, el clic real en el enlace de GitHub de Contacto, con la navegación al destino bloqueada por el navegador de prueba, generó ambos eventos esperados.

El envío real a Resend y los servicios de red propios del despliegue (TLS, proxy o CDN) quedan fuera de esta comprobación local. Los enlaces de GitHub y de credenciales devolvieron 200 en la verificación directa; LinkedIn no permitió acceder al perfil completo durante la investigación.
