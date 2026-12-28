# Cambios del portfolio

## Revisión del mapa, el perfil y la telemetría

- **Diagnóstico:** Chromium reprodujo una placa que sobresalía unos 23 px del escenario a 1366 px, rótulos de 10,88 px en móvil y un panel fijo que invadía el pie. La matriz CSS 3D permaneció constante durante los ciclos de scroll, por lo que la ampliación progresiva descrita no se reprodujo en esta versión. Los fallos medidos procedían de dimensionar la placa antes de proyectarla, inclinar los rótulos junto a ella y reservar espacio inadecuado para el panel. Las portadas al lado del texto también comprimían las fichas móviles. En el arrastre táctil, la pérdida de captura del hijo al transferirla al mapa no debe cancelar el gesto del mapa.
- **Interfaz:** `src/components/topology.tsx`, `src/app/globals.css` y `src/components/portfolio.tsx`. Se mantienen CSS 3D y SVG. La placa se dimensiona y centra dentro del escenario; las anclas proyectadas sitúan controles planos en celdas que no se solapan. Límites combinados: cabeceo 10–26°, giro horizontal ±12°, alabeo −5°, perspectiva 1200 px, sin escalado, traslación acumulada ni inercia artificial. El movimiento reducido desactiva el paralaje. En móvil el mapa sigue siendo desplegable y el deslizamiento vertical sigue siendo nativo. Rótulos y textos desde 1rem, con las fichas apiladas donde faltaba ancho.
- **Contenido:** `src/data/portfolio.ts` consolida la trayectoria, la formación, las habilidades y HackerOne como investigación independiente. Conserva los proyectos anteriores, las certificaciones y los laboratorios. Los documentos privados no se publican ni se importan. Las discrepancias están en [FUENTES.md](FUENTES.md#discrepancias-para-revisión-del-titular).
- **Datos:** `server.mjs`, rutas de `interactions` y módulos `src/lib/portfolio-telemetry-*`. SQLite v2 conserva el histórico anterior sin asignarle una identidad. El resumen por UUID se deriva del histórico; el borrado se confirma en el panel y exige autorización y protección CSRF. Las preferencias de analítica están en `/privacidad`. No se añadieron dependencias.

| Comprobación | Estado | Ejecución |
|---|---|---|
| Compilación, lint y tipos | PASS | `npm run build`, `npm run lint`, `npm run typecheck` |
| Contacto, validación y límites | PASS | `node --test scripts/check-contact.mjs`, 5 pruebas existentes |
| Telemetría, migración, filtros, IP, concurrencia, idempotencia, autorización y borrado | PASS | `node scripts/check-interactions.mjs`, integración existente ampliada sobre una base de prueba |
| Mapa, tipografía, contenido, teclado, arrastre táctil, privacidad y confirmación de borrado | PASS | `node scripts/check-browser.mjs`, nuevo escenario Chromium/CDP en las cuatro resoluciones y a 0 %, 30 %, 70 % y 100 % de scroll |
| UUID y reversión | PASS | Dos perfiles Chromium independientes; cambio de IP en integración. La reversión v2→v1 se ejecutó sobre una copia de prueba y conservó todas sus filas |
| Destino TryHackMe | BLOCKED | El proveedor devolvió HTTP 429; se conservó la URL del CV |
| Entrega real de correo y despliegue público | NOT EXECUTED | La validación no envió correo ni usó la base o las claves de producción |

No quedan fallos reproducidos sin corregir en las comprobaciones locales. Las capturas de la revisión están fuera del repositorio en `../capturas-revision/`; la del panel muestra exclusivamente datos de prueba. Véase el [arranque del banco de pruebas](README.md#comprobaciones-y-fuentes) y la [reversión de SQLite](README.md#migración-sqlite-y-reversión).

## Entrega inicial

**Concepto visual: mapa de recorrido.** La pieza 3D es una placa con seis nodos y conexiones, basada en la lectura de topologías. El destino activo se eleva, se distingue por color y muestra su contexto. Los enlaces son la interacción principal, no un duplicado de una animación de portada. La escena no descarga modelos, WASM ni un motor 3D; usa capas CSS, SVG y enlaces nativos.

| Grupo | Archivos |
|---|---|
| Reescritos | `src/app/{layout,page,not-found}.tsx`, `src/app/{robots.ts,globals.css,favicon.ico}`, `src/app/api/send/route.ts`, `next.config.mjs`, `eslint.config.mjs`, `package.json`, `.env.example`, `.gitignore`, `README.md`. |
| Añadidos (interfaz y contenido) | `src/data/portfolio.ts`, `src/components/{portfolio,portfolio-contact,portfolio-events,topology}.tsx`, `src/app/privacidad/page.tsx`, `src/app/icon.svg`, `public/proyectos/*.webp`. |
| Añadidos (servidor y pruebas) | `server.mjs`, `src/app/api/interactions/route.ts`, `src/app/interactions/route.ts`, `src/lib/portfolio-telemetry-*`, `scripts/check-{contact,interactions}.mjs`, `package-lock.json`. |
| Retirados | Blog, CV, `llms.txt`, sitemap de plantilla, telemetría `/api/collect`, componentes y assets 3D/juego/chat originales, datos personales y medios del autor, promoción/funding y configuración de herramientas ya no utilizadas (pnpm, Sass/Tailwind, shadcn). |
| Conservados | [Licencia MIT original](LICENSE); App Router de Next.js y Resend, con lógica y configuración propias; navegación espacial, detalle de proyectos, temas y contacto. |

- [Auditoría de funcionalidades y conexiones](AUDITORIA.md)
- [Fuentes públicas y límites de la verificación](FUENTES.md)
- [Comparación con el portfolio de referencia](REFERENCIA.md)
- [Configuración del servidor y despliegue](README.md#despliegue)

## Verificación

- `npm run lint`, `npm run typecheck` y `npm run build`: correctos.
- Formulario: cinco pruebas de validación y límites, sin envío real por falta de un remitente, un destinatario y una clave de Resend de producción.
- Telemetría: los 340 eventos acumulados durante las pruebas permanecieron en SQLite al reiniciar. `/interactions` devolvió 404 sin clave y con clave incorrecta; con clave correcta, redirección 303 y dashboard 200. Se comprobó retención, proxy de confianza, filtros y limitación de intentos.
- Chromium: los dos temas, navegación por teclado y táctil, mapa durante el desplazamiento, movimiento reducido y fichas. Sin desbordamiento en los tamaños comprobados. Las capturas se entregan en `../capturas/`.
