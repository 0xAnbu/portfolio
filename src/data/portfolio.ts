export const profile = {
  name: "Javier Palacios Botejara",
  github: "https://github.com/0xAnbu",
  linkedin: "https://www.linkedin.com/in/javierpalaciosbotejara/",
  hackerone: "https://hackerone.com/directory/programs",
  hackthebox: "https://profile.hackthebox.com/profile/019cc329-1eb5-7180-bcd0-cc0d1cfccebb",
  tryhackme: "https://tryhackme.com/p/0xAnbu",
  introduction: "Pentesting, Red Team y bug bounty desde una base de más de cinco años en ingeniería de software. Desarrollo herramientas para documentar hallazgos y evaluar cómo se relacionan aplicaciones, identidades, redes y entornos cloud.",
  about: [
    "He trabajado en aplicaciones web y sistemas distribuidos, desde la integración de APIs y servicios de identidad hasta el despliegue y el diagnóstico en producción. Esa experiencia me ayuda a revisar autenticación, permisos y exposición sin perder de vista cómo está construido el sistema.",
    "En evaluaciones autorizadas, combino reconocimiento, enumeración y validación. Documento las condiciones y evidencias de un hallazgo para que otra persona pueda reproducirlo, entender el impacto y revisar la conclusión.",
    "También desarrollo herramientas para observar la actividad de aplicaciones y agentes de IA. Automatizo tareas repetitivas, pero reservo la confirmación de los resultados a la revisión técnica.",
  ],
} as const;

export const sections = [
  { id: "inicio", label: "Inicio", context: "Vista general del perfil y de las áreas de trabajo." },
  { id: "perfil", label: "Sobre mí", context: "Enfoque profesional y forma de abordar una evaluación." },
  { id: "habilidades", label: "Habilidades", context: "Capacidades técnicas, evidencia y aplicaciones." },
  { id: "experiencia", label: "Experiencia", context: "Práctica, formación y credenciales verificables." },
  { id: "proyectos", label: "Proyectos", context: "Decisiones de diseño y código de proyectos públicos." },
  { id: "contacto", label: "Contacto", context: "Canales de contacto para conversaciones profesionales." },
] as const;

export type Section = (typeof sections)[number]["id"];

export const skills = [
  { id: "auditoria", title: "Auditoría y reconocimiento", tags: ["OSINT", "Pentesting web, móvil y de redes", "Burp Suite", "Frida", "Kali Linux"], description: "Delimito activos y fuentes, preparo un inventario de exposición y priorizo qué hipótesis comprobar. En web, reviso autenticación, controles de acceso y lógica de negocio con metodología OWASP y PortSwigger.", proof: "En Inspector-G Lite separo procedencia, observaciones y estado de validación antes de elaborar un informe.", href: "#inspector-g" },
  { id: "infraestructura", title: "Infraestructura e identidad", tags: ["Active Directory", "Windows y Linux", "Cisco", "Wireshark", "Azure", "AWS", "Terraform"], description: "Analizo servicios y protocolos de red, permisos y límites de confianza. He administrado LAN, Wi-Fi y DHCP, y configurado switches, routers y firewalls; aplico ese conocimiento a pruebas de identidad, redes y cloud.", proof: "Formación en redes, Active Directory y evaluación de Azure con CCNA, CRTP y CARTP.", href: "#credenciales" },
  { id: "automatizacion", title: "Ingeniería y automatización", tags: ["Python", "TypeScript", "JavaScript", "PHP", "Java", "Docker", "Jenkins", "GitHub Actions"], description: "Desarrollo y reviso servicios que integran APIs REST, GraphQL, WebSockets y autenticación OAuth. Separo captura, lógica de decisión e interfaz para que cada etapa pueda validarse sin perder contexto.", proof: "AI-Gate separa clasificación, políticas de tráfico y visualización; AgentOffice representa estados y tareas de agentes coordinados.", href: "#proyectos" },
  { id: "ia", title: "Seguridad de IA y agentes", tags: ["Políticas", "Clasificación", "Telemetría"], description: "Evalúo las acciones de un agente fuera del modelo, no solo su texto. Defino controles explícitos y uso la clasificación como una señal auxiliar, no como una decisión infalible.", proof: "AI-Gate distingue tráfico observado, decisión de política y medidas aplicadas en el sistema.", href: "#ai-gate" },
] as const;

export const credentials = [
  { name: "CCNA", issuer: "Cisco", date: "Dic. 2026", links: [{ name: "CCNA", href: "https://www.credly.com/badges/abd98dfb-826f-4db1-8bcf-472327102cf0" }] },
  { name: "OSCP / OSCP+", issuer: "OffSec", date: "Sept. 2026", links: [{ name: "OSCP", href: "https://credentials.offsec.com/a7d351cd-f38d-4e28-aa1d-013850c3b7c5" }, { name: "OSCP+", href: "https://credentials.offsec.com/9e4cca4c-3426-4da3-99b5-674600ec3a56" }] },
  { name: "CRTO", issuer: "Zero-Point Security", date: "Sept. 2026", links: [{ name: "CRTO", href: "https://certs.zeropointsecurity.co.uk/26613082-585a-46cd-b821-4a7aa3254a70" }] },
  { name: "CARTP", issuer: "Altered Security", date: "Jul. 2026", links: [{ name: "CARTP", href: "https://www.credential.net/793a3d9c-a80b-47f7-9496-9720bdc8f8a1" }] },
  { name: "CRTP", issuer: "Altered Security", date: "Feb. 2026", links: [{ name: "CRTP", href: "https://www.credential.net/994958d6-fe86-4b5c-a3c1-2332db6ece4a" }] },
  { name: "PT1", issuer: "TryHackMe", date: "Dic. 2025", links: [{ name: "PT1", href: "https://assets.tryhackme.com/certification-certificate/693d0083610a20b6792b9f60.pdf" }] },
] as const;

export const bugBounty = {
  period: "Desde enero de 2026",
  description: "Investigo vulnerabilidades en programas públicos de HackerOne de forma independiente. Priorizo superficies web y reviso autenticación, control de acceso y lógica de negocio dentro del alcance autorizado.",
  method: "Trabajo con OWASP Top 10 y PortSwigger Web Security. Documento condiciones, evidencias reproducibles e impacto con Burp Suite y herramientas de reconocimiento en Kali Linux.",
} as const;

export const jobs = [
  { role: "Senior Software Engineer", organization: "knowmad mood", period: "Desde 2025",
    description: "Desarrollo frontend y backend con Astro, NestJS y TypeScript. Integro APIs REST, servicios de identidad, autenticación adaptada al riesgo y login social. Doy soporte a despliegues con Docker y Jenkins en AWS y Azure, y analizo incidencias con Kibana y Jaeger." },
  { role: "Senior Product Engineer", organization: "Ontruck", period: "Agosto de 2022 a diciembre de 2024",
    description: "Lideré la arquitectura de aplicaciones web con React, TypeScript y Redux-Saga, con APIs REST y WebSockets. Participé en la migración de la suite logística a SaaS, con requisitos multi-tenant, flujos de autenticación y configuración por cliente." },
  { role: "Analista técnico", organization: "Kosmos Group", period: "Septiembre de 2021 a agosto de 2022",
    description: "Desarrollé y mantuve sistemas CRM y ERP con React, JavaScript, PHP y Laravel; integré sistemas heredados mediante WebSockets y mantuve aplicaciones en Azure. Configuré redes LAN y Wi-Fi con Cisco y DHCP, y diagnostiqué incidencias de conectividad y tráfico con Wireshark." },
] as const;

export const education = [
  ["Máster en Ciberseguridad e IA", "Evolve Academy", "Desde 2026"],
  ["Máster en Ciberseguridad", "Purdue University e IBM", "2024–2025"],
  ["Máster en desarrollo Full-Stack", "The Bridge", "2020–2021"],
  ["Formación superior en sistemas informáticos", "SOIB", "2020–2021"],
  ["Grado en Ciencias", "UIB", "2015–2019"],
] as const;

export const projects = [
  {
    id: "ai-gate", name: "AI-Gate", category: "Seguridad de agentes", status: "Prueba de concepto", mark: "gate",
    summary: "Control de salida para aplicaciones y agentes de IA en Linux: distinguir tráfico y aplicar políticas explícitas.",
    problem: "La revisión de entradas y respuestas no indica por sí sola a qué servicios se conecta una aplicación. Este prototipo explora cómo observar ese tráfico y aplicar una política fuera del modelo.",
    implementation: "El código separa adquisición de tráfico, clasificación supervisada y aplicación de políticas. La interfaz en React presenta decisiones y actividad; el prototipo no equivale a un producto validado para producción.",
    contribution: "Integración de cambios en la consola para mostrar la probabilidad del clasificador como dato informativo, separada de la decisión de política.",
    stack: ["Python", "Linux", "React", "TypeScript"], flow: ["Tráfico saliente", "Clasificación", "Política", "Registro"],
    href: `${profile.github}/AI-Gate`,
    image: { src: "/proyectos/ai-gate.webp", width: 1000, height: 750, alt: "Consola de AI-Gate con métricas y filtros de tráfico de laboratorio", caption: "Consola de monitorización con datos sintéticos, sin aplicación de reglas." },
  },
  {
    id: "agentoffice", name: "AgentOffice", category: "Ingeniería de agentes", status: "Repositorio público", mark: "office",
    summary: "Espacio de coordinación para agentes de programación con estados, tareas y conversaciones compartidas.",
    problem: "En un flujo distribuido cuesta saber qué agente tomó una tarea, en qué estado se encuentra y dónde retomar el trabajo después de una interrupción.",
    implementation: "El repositorio reúne mensajería, seguimiento de tareas y recuperación de contexto. Presenta la actividad desde un tablero, una vista espacial y conversaciones; cada vista da acceso a un aspecto distinto del estado compartido.",
    contribution: "Integración de cambios para recuperar sesiones de agentes en pausa y mejorar la entrega de mensajes a las sesiones activas.",
    stack: ["Python", "Coordinación distribuida", "Visualización"], flow: ["Tareas", "Agentes", "Estado compartido"],
    href: `${profile.github}/AgentOffice`,
    image: { src: "/proyectos/agentoffice.webp", width: 1000, height: 571, alt: "Edificio de AgentOffice con plantas de trabajo y panel lateral de actividad", caption: "Vista del edificio y su panel de actividad en un entorno de demostración." },
  },
  {
    id: "inspector-g", name: "Inspector-G Lite", category: "Gestión de evidencias", status: "Aplicación local", mark: "evidence",
    summary: "Aplicación local para organizar expedientes, revisar evidencias y redactar informes técnicos.",
    problem: "Una observación aislada pierde valor si no queda vinculada al expediente, a su fuente y a su estado de validación.",
    implementation: "FastAPI y Svelte forman una aplicación local. SQLite conserva expedientes, observaciones y adjuntos; la interfaz proyecta sus relaciones en un grafo y genera informes a partir de una selección de evidencias.",
    contribution: "Publicación de la adaptación Lite y documentación visual de la interfaz de investigación.",
    stack: ["Python", "FastAPI", "Svelte", "TypeScript", "SQLite"], flow: ["Expediente", "Observaciones", "Validación", "Informe"],
    href: `${profile.github}/Inspector-G-Lite`,
    image: { src: "/proyectos/inspector-g.webp", width: 1000, height: 407, alt: "Vista de informe de un expediente de prueba en Inspector-G Lite", caption: "Borrador de informe del expediente de demostración «Prueba Docker»." },
  },
] as const;
