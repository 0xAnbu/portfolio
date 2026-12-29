# Javier Palacios Botejara

Portfolio en español de seguridad ofensiva, pruebas de penetración e investigación de controles para agentes. El mapa de recorrido reutiliza el teclado 3D de Naresh Khatri: cada tecla desplaza suavemente a una sección y la tecla de la sección visible permanece pulsada. Al cargar, el teclado da una vuelta y pulsa las seis teclas sin navegar ni emitir sonido; la introducción se omite con movimiento reducido. El tecleo manual se habilita tras el primer clic o pulsación, según la política del navegador. Se puede girar arrastrando y volver a la posición inicial con **Restablecer vista**. En móvil se abre desde un panel compacto. Los enlaces siguen disponibles con teclado o sin WebGL. Claro y oscuro siguen inicialmente la preferencia del sistema y recuerdan la elección manual.

## Desarrollo

Requiere Node.js 24 y npm. Ejecutar desde este directorio:

```sh
npm ci
test -e .env.local || install -m 600 .env.example .env.local
npm run dev
```

Abrir `http://localhost:3000`. La portada, el teclado y los enlaces funcionan sin configurar un backend. Para probar telemetría y administración, configura un PostgreSQL de desarrollo y una clave privada en `.env.local`:

```sh
node --env-file=.env.local scripts/migrate.mjs
npm run dev
```

Para validar la compilación local con esa misma configuración, detén `dev`, ejecuta `npm run build` y arranca `node --env-file=.env.local server.mjs`. Exporta antes las variables de Resend, si lo quieres habilitado **en ese build**. `npm start` también arranca el servidor local con las variables ya exportadas. El servidor local conserva la opción de un proxy HTTPS de confianza y el acceso al portfolio desde LAN; no se ejecuta en Vercel. El panel requiere HTTPS o loopback local.

## Arquitectura y despliegue en Vercel

- `src/app/page.tsx`, `src/components/` y `public/`: portada prerenderizada por Next.js, navegación, teclado WebGL (Three.js, Chibi y GSAP), recursos y fallback. Los chunks con hash usan la caché inmutable de Next/Vercel. La portada no hace SSR ni consulta al servidor. Las capturas WebP se sirven directamente, sin la función de optimización de imágenes.
- `src/app/api/interactions/`, `src/app/api/send/` y `src/app/interactions/`: funciones Node.js en `fra1` para telemetría, contacto por Resend y panel. `src/lib/` contiene validación, sesiones, límites distribuidos y consultas PostgreSQL. No hay servidor Node permanente ni middleware global en Vercel.
- `migrations/`: esquema versionado. Los datos se guardan en PostgreSQL, no en los despliegues. El panel y los endpoints devuelven `Cache-Control: no-store`; el panel no se indexa.

```
npx vercel login

cd portfolio-repo
npx --yes vercel@69.10.0 link --yes --scope acme-e8bc --project portfolio-javier-palacios
npx --yes vercel@69.10.0 deploy --prod --skip-domain --scope acme-e8bc --yes
# https://portfolio-javier-palacios-aauzn7xes-acme-e8bc.vercel.app

DEPLOYMENT='https://portfolio-javier-palacios-aauzn7xes-acme-e8bc.vercel.app'
npx --yes vercel@69.10.0 promote "$DEPLOYMENT" --scope acme-e8bc --yes
``` 


### Entornos y secretos

| Variable | Uso |
|---|---|
| `INTERACTIONS_DATABASE_URL` | PostgreSQL, solo servidor. En Neon, URL TLS preferiblemente pooled para el runtime. |
| `INTERACTIONS_DASHBOARD_KEY` | Clave de administración aleatoria de 32–512 caracteres; solo servidor. Generar con un gestor de secretos o `openssl rand -hex 32` y guardar sin compartir. |
| `INTERACTIONS_RETENTION_DAYS` | 30 por defecto; rango 1–365. |
| `RESEND_API_KEY`, `CONTACT_FROM`, `CONTACT_TO` | Opcionales. Si están las tres en build y runtime, se habilita el formulario. `CONTACT_FROM` exige un dominio verificado en Resend. Con o sin formulario se conservan los enlaces directos. |
| `PORTFOLIO_ORIGIN` | Opcional: restringe el formulario a un origen canónico, sin ruta ni barra final. |
| `PORT`, `PORTFOLIO_HOST`, `TRUSTED_PROXY_IP` | Solo servidor local. Si activas un proxy, debe conservar `Host` y sobrescribir `X-Real-IP` y `X-Forwarded-Proto`. |

Usa bases/ramas y credenciales distintas en Development, Preview y Production; no clones filas de producción para QA. Guarda las claves en Vercel Environment Variables por entorno, como sensibles y sin prefijo público. Para ejecutar una migración proporciona la URL mediante variables de proceso o un archivo privado fuera del repo; no la escribas en la línea de comandos. No uses `.env.local` para guardar credenciales de producción.

### Primera publicación y actualizaciones

1. Identifica el proyecto correcto con `vercel project ls` y `vercel project inspect`, y vincula con `vercel link --yes --scope <equipo> --project <proyecto>`. El preset en `vercel.json` es Next.js con `npm ci`; no hace falta conectar Git ni cambiar DNS.
2. Conecta PostgreSQL en `fra1` o en la región más próxima disponible. En Marketplace, comprueba los planes con `vercel integration add neon --help`; `free_v3` es el plan gratuito mostrado por la CLI. Acepta las condiciones solo con autorización del titular. Conecta la base de producción solo a Production y usa una rama vacía o una base aislada para Preview, con sus propias credenciales.
3. En cada destino, ejecuta `node scripts/migrate.mjs` con `INTERACTIONS_DATABASE_URL` del entorno correspondiente. La CLI verifica las versiones y los checksums. No ejecuta DDL durante una petición.
4. Ejecuta las pruebas locales. Para inspeccionar qué se sirve estáticamente, usa `vercel pull --yes --environment=preview` y `vercel build`: el prerender de `/` debe incluir `index.prerender-fallback.html` con `expiration: false` en `.vercel/output/functions/`, sin rewrite global a una función. Usa Preview protegido para comprobar telemetría, panel y WebGL con datos de prueba. En un proyecto nuevo no presupongas que el primer despliegue no va a asignar un dominio. `vercel deploy --prod --skip-domain` omite los alias personalizados, pero la URL generada de producción puede apuntar al nuevo despliegue; confirma la protección antes de usarlo. Haz el build remoto si necesitas que el formulario se habilite con las variables sensibles de ese entorno.
5. Comprueba el despliegue, las migraciones, el aislamiento de entornos y la protección de `/interactions` antes de `vercel promote <url-o-id>`. Si ya había producción, guarda el ID anterior. Para revertir el alias usa `vercel rollback <id-anterior>`, siempre que ese despliegue sea compatible con el esquema actual. Revertir el código no revierte ni borra las interacciones.

No habilites servicios de pago automáticamente. Consulta [Vercel Hobby](https://vercel.com/docs/plans/hobby) y [Neon Free](https://neon.com/pricing) antes de aprovisionar: el uso gratuito tiene límites de cómputo, transferencia y almacenamiento. El backend o PostgreSQL pueden arrancar en frío; la portada CDN no los necesita. No hay tráfico artificial para mantenerlos activos.

### Importar histórico SQLite

Conserva una copia SQLite consistente (`.backup` o la API backup de SQLite), con permisos `0600`, fuera del repositorio. No copies únicamente el archivo principal si se usa WAL. Importa cada origen por separado: no mezcles histórico de pruebas con producción. Aplica primero el esquema y, **antes de recibir eventos en el destino**, ejecuta:

```sh
node scripts/migrate-sqlite.mjs /ruta/absoluta/interactions.sqlite
```

El importador acepta v1 y v2, verifica integridad, compara los campos de los eventos y los recibos y revierte ante discrepancias. Los registros antiguos sin atribución siguen sin UUID. El mismo snapshot no se importa dos veces ni restaura filas borradas; el comando rechaza mezclar copias diferentes en un mismo destino. No borres originales después de migrar.

### Telemetría y panel

La visita se programa después de hidratar y pintar la portada. Las acciones se envían en segundo plano desde una cola en memoria de 16 eventos; cada evento caduca a los 30 segundos, tiene hasta tres intentos y conserva su identificador al reintentarse. Se respeta `Retry-After`, DNT y GPC. Al cerrar la página solo se intenta una entrega en curso con `keepalive`; nunca se garantiza la entrega.

La cookie propia de visitante contiene un UUID y caduca a los 90 días. Una visita empieza con la primera carga o tras 30 minutos de inactividad. Cargas de página y consultas de sección no cuentan como acciones deliberadas. En el mapa se registran la selección de una tecla, el restablecimiento y cada arrastre completado una sola vez. No se registran `hover`, movimientos del cursor, contenido de formularios ni rutas o consultas del referente.

Sin sesión, `/interactions` devuelve 404. Para abrirlo, usa `https://<dominio>/interactions?q=<clave>` (codifica la clave como parámetro URL). Con la clave correcta se crea una sesión de 30 minutos y se redirige inmediatamente a `/interactions` sin la consulta. No compartas ni guardes el enlace con la clave: la petición inicial puede quedar en el historial o en registros de infraestructura. El cierre de sesión revoca la cookie y un perfil autenticado no registra telemetría. El panel mantiene filtros, paginación, estadísticas y confirmación de borrado por evento, visitante o histórico. La base retiene recibos de deduplicación durante 24 horas. La purga física es oportunista cuando se usa la API, nunca mediante pings periódicos. Las filas fuera de retención no se muestran; las copias y backups conservan su propia caducidad.

La implementación no certifica cumplimiento del RGPD. Antes de publicar, el responsable debe revisar la base jurídica, la información al visitante, la conservación real, los encargados de tratamiento y el canal de derechos.

## Comprobaciones y fuentes

```sh
npm ci
npm run lint
npm run typecheck
npm run build
```

Crea bases PostgreSQL **locales y desechables** separadas con nombres `portfolio_test_*`. Para contacto, aplica `node scripts/migrate.mjs` con `INTERACTIONS_DATABASE_URL` de la base de contacto y ejecuta `PORTFOLIO_TEST_DATABASE_URL=… node --test scripts/check-contact.mjs`; se usa un servidor de correo de prueba. Para integración, proporciona una base vacía distinta con `PORTFOLIO_TEST_DATABASE_URL=… node scripts/check-interactions.mjs`; el script aplica el esquema e importa datos sintéticos.

Para Chromium, arranca una compilación del portfolio con `PORT=19327`, `PORTFOLIO_ORIGIN=http://localhost:19327` y una base de navegador separada. Arranca Chromium con perfil aislado y `--remote-debugging-port=19328` (en headless sin GPU, `--use-angle=swiftshader --enable-unsafe-swiftshader`):

```sh
PORTFOLIO_TEST_URL=http://localhost:19327 CHROMIUM_CDP=http://127.0.0.1:19328 \
  node scripts/check-browser.mjs --independence
PORTFOLIO_TEST_URL=http://localhost:19327 CHROMIUM_CDP=http://127.0.0.1:19328 \
  node scripts/check-browser.mjs
```

La primera comprobación simula siete fallos de telemetría sin usar la base. La segunda verifica la interfaz y WebGL; `PORTFOLIO_SCREENSHOTS=…` activa capturas. Con `PORTFOLIO_TEST_ADMIN_KEY_FILE` apuntando a un archivo privado con la clave de la **instancia aislada de prueba**, comprueba el panel y la eliminación de un evento creado por la prueba.

- [Fuentes profesionales, certificados y capturas](FUENTES.md).
- [Análisis de la referencia visual](REFERENCIA.md).
- [Auditoría de funcionalidades y conexiones](AUDITORIA.md).
- Actualiza `CV.md` y `LINKEDIN.md` fuera del repositorio, luego contrasta cargos, fechas y enlaces con `src/data/portfolio.ts`. Incorpora solo campos destinados a publicación en `profile`, `jobs`, `bugBounty`, `education`, `skills`, `credentials` y `projects`. No copies los documentos a `public/`, no los importes desde código y registra las discrepancias en `FUENTES.md`. Ejecuta las pruebas de navegación y contenido para comprobar el resultado.

El modelo `keycaps.glb`, la carcasa, el cursor elástico y las muestras de tecleo proceden de [3d-portfolio, revisión `0e96988`](https://github.com/Naresh-Khatri/3d-portfolio/tree/0e9698831d68cbc5c1bab3d48a6de884fbe6a270), con su [licencia MIT y aviso de copyright](LICENSE).
