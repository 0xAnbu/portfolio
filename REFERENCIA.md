# Referencia de diseño: portfolio de Kristina Solomatova Sabitova

La idea aprovechable es la ruta de lectura: entender quién está detrás del sitio, ver pruebas de su trabajo y encontrar cómo contactar. La escena 3D aporta personalidad, pero no debería controlar esa ruta ni contener información exclusiva.

## Fuentes y alcance

- [Sitio publicado][sitio]: lectura del HTML e inspección visual con Chromium ya instalado, sin descargar navegador. Se revisó en escritorio (1440 × 1000) y con un viewport móvil emulado (390 × 844), incluyendo el menú, el catálogo, una ficha en ambos tamaños y la cuadrícula de habilidades con movimiento reducido. No se comprobó el teclado 3D tecla por tecla, la reproducción de las demos ni el comportamiento en un móvil físico.
- [Repositorio público][repo]: inspección visual de la pestaña **Code** y lectura estática del [árbol en `8531263`][revision], el [README][readme] y los componentes enlazados abajo. El README y el pie del sitio atribuyen la plantilla base a [Naresh Khatri][base] (MIT). Esa atribución no se toma como permiso para reutilizar materiales de esta adaptación.

## Componentes y patrones aprovechables

| Componente | Qué hace la referencia | Qué adaptar sin copiar |
| --- | --- | --- |
| **Cabecera y menú** | Marca a la izquierda; controles de tema y menú a la derecha en escritorio. El menú superpuesto muestra los destinos en gran formato y enlaza a las secciones de la página. [Cabecera][header] · [destinos][nav] | Usar rótulos cortos y anclas estables. El menú debe poder abrirse y cerrarse con teclado, devolver el foco al disparador al cerrarse y funcionar sin previsualizaciones ni animación. |
| **Portada** | Nombre de gran escala, rol en segundo plano y acciones hacia trabajo y contacto. En escritorio el texto y la pieza 3D ocupan áreas distintas; en móvil domina la columna de texto y la acción principal tiene más peso que los enlaces auxiliares. [Portada][hero] · [escena][scene] | Mostrar nombre, especialidad y acción principal desde el primer render. Reservar un espacio para un recurso visual propio sin retrasar el contenido ni sacrificar la legibilidad al estrechar la pantalla. |
| **Sobre mí y experiencia** | La biografía combina una frase de entrada con párrafos y dos grupos de etiquetas. La trayectoria usa fichas con cargo, organización, periodo y viñetas; las tecnologías se añaden donde hay datos. [Biografía][about] · [experiencia][experience] | Separar relato y evidencia: breve presentación personal, después fichas fáciles de escanear con contribuciones y resultados. Las etiquetas aportan contexto, no sustituyen la descripción. |
| **Habilidades** | La escena Spline asocia habilidades con teclas. Al desactivar el 3D por movimiento reducido o ahorro de datos, el código presenta una cuadrícula HTML con iconos y nombres; esta variante se vio en Chromium. [Sección][skills] · [preferencias][perf] | Hacer que la lista semántica sea la base, disponible aunque no carguen JavaScript, WebGL o sus recursos. Cualquier visualización propia debe reutilizar los mismos datos, no ser la única forma de leerlos. |
| **Proyectos** | Tarjetas de proporción común, con título y categoría sobre un degradado. Se vieron tres columnas en escritorio y una en móvil. La ficha abre un diálogo centrado en escritorio y un panel inferior desplazable en móvil; el código muestra enlaces, vídeo y galería según el proyecto. [Tarjetas][projects] · [diálogo adaptable][dialog] · [datos y medios][media] | Mantener un primer nivel breve y dedicar la ficha a problema, aportación y resultado, con capturas propias. Mostrar el estado real y solo enlaces disponibles. Evitar duplicar la misma acción en cabecera y cuerpo, como se vio en la ficha abierta. |
| **Contacto** | Una tarjeta con una invitación breve y enlaces a correo, GitHub y LinkedIn. El sitio de referencia no tiene formulario de envío. [Contacto][contact] | Tomar la jerarquía clara, no el mecanismo: el formulario de este portfolio conserva su propio contrato. Distinguir envío, confirmación y error; dejar una vía directa de contacto si está disponible. |

## Criterios para el diseño propio

- **Identidad propia.** La referencia consigue contraste con un fondo oscuro casi monocromo, titulares amplios, texto secundario atenuado y acentos concentrados en las capturas. Reutilizar la lógica de jerarquía, no sus tipografías, colores exactos, composiciones, textos, CSS o recursos. Usar material propio o con licencia comprobada.
- **Dar prioridad al contenido.** En las vistas de proyectos quedó un vacío amplio entre título y tarjetas, también en móvil. Evitar alturas pensadas para la escena cuando esta no se muestra: tras un salto de navegación, el encabezado y el comienzo del contenido deben quedar a la vista sin un desplazamiento extra.
- **Accesibilidad y traducción completas.** Probar contraste en claro y oscuro, foco visible, teclado y cierre de fichas con retorno al disparador. No exigir `hover`, arrastre o sonido. La referencia mostró un aviso de movimiento reducido en inglés encima del catálogo móvil; respetar la preferencia del sistema sin interrumpir y mantener también los avisos y controles en español.
- **Cargar el detalle cuando se necesita.** Mantener las portadas livianas y con dimensiones reservadas; diferir galerías, vídeos y escena, sin reproducción automática. El código de referencia limita la resolución de la escena y la pausa al ocultarse la pestaña. Su README reconoce dos dependencias externas del 3D (`unpkg.com` para WASM y `fonts.gstatic.com` para fuentes de la escena): no asumir que exportar HTML elimina las peticiones de terceros. [Escena][scene] · [README][readme]
- **No trasladar el despliegue.** La referencia usa exportación estática de Next.js y publica bajo `/portfolio/` en GitHub Pages. Es contexto de su implementación, no una recomendación de cambiar el servidor ni su API de contacto. [Configuración de Next][next] · [flujo de publicación][deploy]

[sitio]: https://kristinasabitova.github.io/portfolio/
[repo]: https://github.com/KristinaSabitova/portfolio
[revision]: https://github.com/KristinaSabitova/portfolio/tree/85312633b31bf43131140e79add47ae8bd310219
[readme]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/README.md
[base]: https://github.com/Naresh-Khatri/3d-portfolio
[header]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/header/header.tsx
[nav]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/header/config.ts
[hero]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/sections/hero.tsx
[scene]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/animated-background.tsx
[about]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/sections/about.tsx
[experience]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/sections/experience.tsx
[skills]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/sections/skills.tsx
[perf]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/hooks/use-perf-profile.tsx
[projects]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/sections/projects.tsx
[dialog]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/ui/responsive-dialog.tsx
[media]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/data/projects.tsx
[contact]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/src/components/sections/contact.tsx
[next]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/next.config.mjs
[deploy]: https://github.com/KristinaSabitova/portfolio/blob/85312633b31bf43131140e79add47ae8bd310219/.github/workflows/deploy.yml
