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

La vista previa utiliza una base distinta de la predeterminada de desarrollo. El panel `/interactions` permanece cerrado si no proporcionas `INTERACTIONS_DASHBOARD_KEY` al arrancar.

## Publicar el portfolio con telemetría

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) solo sirve archivos estáticos. No ejecuta el servidor de Next.js, SQLite, `/interactions` ni el formulario. Puedes guardar el código en [GitHub](https://github.com/0xAnbu/portfolio) y servir la aplicación completa desde una VM con Node.js y un dominio HTTPS. No publiques `.next`, bases SQLite, `.env.local` ni la clave del panel en Pages.

### Servidor público: Node.js y Caddy

En un servidor Linux con systemd, Node.js 24+ y npm instalados para todo el sistema, Caddy, Git y OpenSSL:

1. Sube tus commits con `git push origin main`. Haz que un dominio como `portfolio.example.com` apunte a la IP pública de la VM (registro DNS `A`, y `AAAA` solo si hay IPv6 operativo). Permite tráfico entrante a `80/tcp` y `443/tcp`. No expongas `3000/tcp`.
2. Clona y compila con un usuario de servicio no privilegiado:

   ```sh
   sudo useradd --system --create-home --shell /usr/sbin/nologin portfolio
   sudo install -d -o portfolio -g portfolio -m 0755 /opt/portfolio
   sudo install -d -o portfolio -g portfolio -m 0700 /var/lib/portfolio
   sudo -u portfolio -H git clone https://github.com/0xAnbu/portfolio.git /opt/portfolio
   cd /opt/portfolio
   sudo -u portfolio -H npm ci
   sudo -u portfolio -H npm run build
   ```

   Si el repositorio es privado, configura una clave de despliegue de solo lectura para el usuario `portfolio` y usa `git@github.com:0xAnbu/portfolio.git`. Mantén `/var/lib/portfolio` en un volumen local persistente compatible con WAL; no lo reemplaces al actualizar el código.
3. Crea `/etc/portfolio.env` con permisos `0600` y edítalo con `sudoedit /etc/portfolio.env`:

   ```sh
   sudo test -e /etc/portfolio.env || sudo install -m 0600 /dev/null /etc/portfolio.env
   sudoedit /etc/portfolio.env
   ```

   ```dotenv
   PORT=3000
   PORTFOLIO_HOST=127.0.0.1
   PORTFOLIO_ORIGIN=https://portfolio.example.com
   TRUSTED_PROXY_IP=127.0.0.1
   INTERACTIONS_DB_PATH=/var/lib/portfolio/interactions.sqlite
   INTERACTIONS_RETENTION_DAYS=30
   ```

   Sustituye el dominio. Genera una clave con `openssl rand -hex 32`, guárdala en tu gestor de secretos y añádela al archivo como `INTERACTIONS_DASHBOARD_KEY`. Sin clave, `/interactions` no abre. `PORTFOLIO_ORIGIN` es el origen permitido para el formulario de contacto; no limita los hosts HTTPS desde los que funciona Interactions.
4. Crea `/etc/systemd/system/portfolio.service`:

   ```ini
   [Unit]
   Description=Portfolio
   After=network.target

   [Service]
   User=portfolio
   WorkingDirectory=/opt/portfolio
   Environment=NODE_ENV=production
   EnvironmentFile=/etc/portfolio.env
   ExecStart=npm start
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

5. Añade al `Caddyfile` este sitio (sustituye el dominio):

   ```caddyfile
   portfolio.example.com {
     reverse_proxy 127.0.0.1:3000 {
       header_up X-Real-IP {remote_host}
       header_up X-Forwarded-Proto {http.request.scheme}
     }
   }
   ```

   Caddy conserva `Host` y gestiona el certificado público. No copies esta configuración detrás de un CDN sin adaptar la cadena de confianza: `{remote_host}` sería el nodo del CDN. Deja los logs de acceso desactivados para `/interactions` también en CDN y proxies: la primera URL lleva `?q=…`, aunque se limpia de inmediato.
6. Arranca y comprueba desde otra red:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now portfolio
   sudo caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   curl -I https://portfolio.example.com/
   curl -I https://portfolio.example.com/interactions  # 404 sin sesión
   ```

   Usa `npm start`, no `next start`, y mantén una única instancia de Node. En tu navegador administrativo abre `https://portfolio.example.com/interactions?q=<clave>` directamente, sin compartir el enlace. La sesión dura 30 minutos y se invalida al reiniciar el proceso. Para probar el registro, abre la portada desde otro perfil de navegador. El perfil con sesión de administrador no cuenta.

### Acceso desde otra IP o dominio

No hay lista de IP de administradores. Puedes entrar desde cualquier red donde alcance el servidor, con HTTPS y la clave. Para usar otro nombre o IP en la URL del panel, ese nombre o IP debe estar servido por el proxy con un certificado válido. Las sesiones son propias de cada host y los eventos van a la misma base del servidor.

En LAN, la telemetría funciona desde `http://192.168.x.x:3000`. Las cookies de visitante de HTTP y HTTPS son distintas. El panel sigue reservado a HTTPS o `http://localhost:3000` desde el propio servidor. Para abrirlo desde otra IP de la LAN, usa el dominio público por HTTPS o configura el proxy para `https://<IP-LAN>` con `tls internal` y confía en la CA de Caddy en cada dispositivo. No envíes la clave por HTTP desde otro dispositivo.

### Si quieres una entrada en GitHub Pages

Después de publicar la app en su dominio HTTPS, añade un `docs/index.html` con un enlace a ese dominio. Sube el archivo y activa **Settings → Pages → Deploy from a branch → `main` → `/docs` → Save**. `https://0xanbu.github.io/portfolio/` será una portada con enlace; la aplicación y sus datos seguirán en el servidor Node.

Una carga de la portada se registra tanto en desarrollo como en producción. La cookie propia contiene un UUID aleatorio y caduca a los 90 días. El UUID identifica un perfil de navegador, no una IP ni una persona. Una visita empieza con la primera carga o tras 30 minutos de inactividad. Cargas de página y consultas de sección no cuentan como acciones deliberadas. En el mapa se registran la selección de una tecla, el restablecimiento y cada arrastre completado una sola vez. No se registran `hover`, movimientos del cursor, contenido de formularios ni consultas del referente.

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
