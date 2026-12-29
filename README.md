# Javier Palacios Botejara

Portfolio en español de seguridad ofensiva, pruebas de penetración e investigación de controles para agentes. El mapa de recorrido reutiliza el teclado 3D de Naresh Khatri: cada tecla desplaza suavemente a una sección y la tecla de la sección visible permanece pulsada. Al cargar, el teclado da una vuelta y pulsa las seis teclas sin navegar ni emitir sonido; la introducción se omite con movimiento reducido. El tecleo manual se habilita tras el primer clic o pulsación, según la política del navegador. Se puede girar arrastrando y volver a la posición inicial con **Restablecer vista**. En móvil se abre desde un panel compacto. Los enlaces siguen disponibles con teclado o sin WebGL. Claro y oscuro siguen inicialmente la preferencia del sistema y recuerdan la elección manual.

## Desarrollo

Requiere Node.js 24 y npm. Ejecutar desde este directorio:

```sh
npm ci
test -e .env.local || install -m 600 .env.example .env.local
npm run dev
```

Abrir `http://localhost:3000`. Las variables de `.env.local` no se versionan. El contacto directo por LinkedIn y GitHub está disponible sin credenciales; para habilitar el formulario se requieren `RESEND_API_KEY`, `CONTACT_FROM` (remitente de un dominio verificado en Resend) y `CONTACT_TO` (buzón receptor). El navegador no recibe estos valores. El servidor remite el mensaje en texto plano mediante Resend.

## Probar la versión de producción en local

Con el código de este portfolio ya descargado y **Node.js 24 o superior**, ejecuta:

```sh
cd "$HOME/Development/Portfolio/3d-portfolio"
npm ci
npm run build

install -d -m 700 "$HOME/.local/share/portfolio-preview"
PORT=3000 \
PORTFOLIO_HOST=127.0.0.1 \
PORTFOLIO_ORIGIN=http://localhost:3000 \
INTERACTIONS_DB_PATH="$HOME/.local/share/portfolio-preview/interactions.sqlite" \
npm start
```

Deja esa terminal abierta y abre **[http://localhost:3000](http://localhost:3000)** en el navegador (en Linux, también puedes ejecutar `xdg-open http://localhost:3000` desde otra terminal). No hace falta copiar `.env.example` ni configurar Resend para ver el sitio. Si ya hay un servidor de desarrollo abierto en este directorio, deténlo antes de compilar. Para usar otro puerto, cambia también `PORTFOLIO_ORIGIN` y la URL del navegador.

La vista previa utiliza una base distinta de la predeterminada de desarrollo. Para probar registros, concede el permiso en **Privacidad y analítica**. El panel `/interactions` permanece cerrado si no proporcionas `INTERACTIONS_DASHBOARD_KEY` al arrancar.

## Despliegue

Usar un servidor Node persistente o una VM pequeña; **GitHub Pages no ejecuta el backend ni SQLite**. Compilar con `npm ci && npm run build`. Conservar el directorio de aplicación completo, incluidos `server.mjs`, `src/lib`, `.next`, `public`, `package.json` y las dependencias de ejecución. Arrancar con `npm start`, no con `next start`. No configurar secretos exclusivamente como GitHub Actions Secrets: inyectarlos en el runtime del servidor.

1. Crear un usuario no privilegiado para el proceso y un directorio de estado dedicado fuera del repositorio (p. ej. `/var/lib/portfolio`, propietario del servicio, modo `0700`). Usar un volumen local persistente compatible con WAL; conservarlo al sustituir la aplicación. No usar `/tmp`, una carpeta pública ni un volumen de red sin garantías de SQLite.
2. Configurar `PORT=3000`, `PORTFOLIO_HOST=127.0.0.1`, `PORTFOLIO_ORIGIN=https://<dominio>` e `INTERACTIONS_DB_PATH=/var/lib/portfolio/interactions.sqlite`. Mantener una única instancia del servicio. Generar con `openssl rand -hex 32` y guardar el resultado como `INTERACTIONS_DASHBOARD_KEY` en el gestor de secretos o archivo de entorno del servicio (permisos `0600`). Sin clave, el dashboard permanece cerrado. Fijar `INTERACTIONS_RETENTION_DAYS` de 1 a 365 (30 por defecto).
3. Configurar proxy TLS. Si es el único proxy y comparte host con Node, añadir `TRUSTED_PROXY_IP=127.0.0.1` y hacer que el proxy **sobrescriba** `X-Real-IP` con la IP del socket que observa. No exponer el puerto Node directamente. Ejemplo de Caddy, sin logs de acceso en este sitio:

   ```caddyfile
   portfolio.example.com {
     reverse_proxy 127.0.0.1:3000 {
       header_up X-Real-IP {remote_host}
     }
   }
   ```

   No copiar esa configuración detrás de un CDN sin adaptar la cadena de confianza: `{remote_host}` sería el nodo del CDN. El servidor no usa `X-Forwarded-For`. Desactivar logs de URL para el panel privado en cualquier proxy/CDN u observabilidad que esté delante; la primera URL lleva `?q=…`, aunque el navegador se redirige de inmediato.
4. Ejecutar `npm start` desde el release mediante el supervisor del sistema, con reinicio automático y las variables anteriores. Comprobar `https://<dominio>/`, `/privacidad` y que `/interactions` devuelve 404 sin sesión. Abrir una vez `/interactions?q=<clave>` directamente, sin compartir el enlace. La cookie `HttpOnly`, `Secure`, `SameSite=Lax` dura 30 minutos y deja de ser válida al reiniciar el proceso. La clave no se devuelve en el HTML.

La analítica propia está disponible tanto con `npm run dev` como con `npm start`, pero en ambos está desactivada hasta que el navegador da permiso desde **Privacidad y analítica**. `NEXT_TELEMETRY_DISABLED=1` desactiva la telemetría de Next.js, no la del portfolio. Se respeta GPC y DNT y se excluye la sesión administrativa. La cookie propia contiene un UUID aleatorio y caduca a los 90 días. El UUID identifica un perfil de navegador, no una IP ni una persona. Una visita empieza con el primer evento o tras 30 minutos de inactividad. Cargas de página y consultas de sección no cuentan como acciones deliberadas. En el mapa se registran la selección de una tecla, el restablecimiento y cada arrastre completado una sola vez. No se registran `hover`, movimientos del cursor, contenido de formularios ni consultas del referente.

El resumen se consulta sobre el histórico conservado: no hay contadores duplicados. Los filtros seleccionan perfiles con eventos que coinciden; sus cifras cuentan todo lo conservado. El panel permite revisar y confirmar el borrado de eventos, visitantes, todos los perfiles identificados o el histórico completo. Las referencias aleatorias de reintento no identifican a visitantes y se purgan al cumplir 24 horas; evitan volver a insertar eventos recientemente eliminados al recibir un reintento.

## Migración SQLite y reversión

Antes de actualizar un despliegue existente, detén el proceso y guarda una copia consistente de la base con `.backup` de SQLite o con la API de backup de SQLite, en un archivo protegido fuera del repositorio. La migración de v1 a v2 es transaccional: conserva las filas previas y no les inventa un UUID. Los eventos antiguos permanecen como histórico sin atribución. No copies únicamente el archivo principal mientras el WAL esté activo.

Para volver a v1, detén el servidor y trabaja sobre una **copia** de la base actual. Comprueba `PRAGMA user_version` (debe ser `2`) y ejecuta:

```sql
BEGIN IMMEDIATE;
UPDATE interactions SET type = 'visit' WHERE type = 'pageview';
DROP INDEX interactions_visitor_time;
DROP INDEX interactions_event_ref;
ALTER TABLE interactions DROP COLUMN visitor_uuid;
ALTER TABLE interactions DROP COLUMN event_ref;
DROP TABLE interaction_receipts;
PRAGMA user_version = 1;
COMMIT;
PRAGMA integrity_check;
```

La reversión conserva las filas, pero descarta la atribución por UUID y recupera la semántica v1 de contar cada carga como visita. Conserva el archivo v2 y usa la copia comprobada en `INTERACTIONS_DB_PATH` al arrancar la versión anterior. Los backups tienen su propia caducidad: un borrado en el panel no borra copias ya tomadas.

La implementación no certifica cumplimiento del RGPD. Antes de publicar, el responsable debe revisar la base jurídica, la información al visitante, la conservación real (incluidos backups), los encargados de tratamiento y el canal de derechos.

## Comprobaciones y fuentes

```sh
npm run lint
npm run typecheck
npm run build
node --test scripts/check-contact.mjs
node scripts/check-interactions.mjs
```

Las pruebas de interacciones ejecutan la compilación ya generada, abren un puerto local y crean una base temporal separada. No necesitan una clave real. Las pruebas del formulario comprueban validación y límites, no envían correo real.

`scripts/check-browser.mjs` usa Chromium instalado mediante CDP; no descarga un navegador. Arranca Chromium con un perfil aislado y `--remote-debugging-port=19328` (en headless sin GPU, `--use-angle=swiftshader --enable-unsafe-swiftshader`), y una compilación del portfolio con `PORTFOLIO_ORIGIN=http://localhost:19327`, `PORT=19327` y una base de prueba separada. Ejecuta:

```sh
PORTFOLIO_TEST_URL=http://localhost:19327 \
CHROMIUM_CDP=http://127.0.0.1:19328 \
PORTFOLIO_SCREENSHOTS=../capturas-teclado \
node scripts/check-browser.mjs
```

Para probar la confirmación administrativa en el navegador, apunta `PORTFOLIO_TEST_ADMIN_KEY_FILE` a un fichero privado que contenga solo la clave de la **instancia de prueba**. La prueba confirma la eliminación de un evento que ella misma registra.

- [Fuentes profesionales, certificados y capturas](FUENTES.md).
- [Análisis de la referencia visual](REFERENCIA.md).
- [Auditoría de funcionalidades y conexiones](AUDITORIA.md).
- Actualiza `CV.md` y `LINKEDIN.md` fuera del repositorio, luego contrasta cargos, fechas y enlaces con `src/data/portfolio.ts`. Incorpora solo campos destinados a publicación en `profile`, `jobs`, `bugBounty`, `education`, `skills`, `credentials` y `projects`. No copies los documentos a `public/`, no los importes desde código y registra las discrepancias en `FUENTES.md`. Ejecuta las pruebas de navegación y contenido para comprobar el resultado.

El modelo `keycaps.glb`, la carcasa, el cursor elástico y las muestras de tecleo proceden de [3d-portfolio, revisión `0e96988`](https://github.com/Naresh-Khatri/3d-portfolio/tree/0e9698831d68cbc5c1bab3d48a6de884fbe6a270), con su [licencia MIT y aviso de copyright](LICENSE).
