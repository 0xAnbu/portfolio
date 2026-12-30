import { beginDashboardSession, dashboardEnabled, dashboardSession } from "@/lib/portfolio-dashboard-session";
import { consumeRateLimit } from "@/lib/portfolio-telemetry-db";
import { boundedText } from "@/lib/portfolio-telemetry-body";
import {
  EVENT_TYPES, SECTIONS, isEventType, isSection, type EventType, type Section,
} from "@/lib/portfolio-telemetry-events";
import { DASHBOARD_HEADERS, isUuid, normalizeIp, requestContext, safeEqual, sameOrigin, sessionCookie } from "@/lib/portfolio-telemetry-ingress.mjs";
import {
  DAY_MS, deleteEvents, EVENTS_PER_PAGE, getRetentionDays, readDashboard, SORTS,
  type DailyCounts, type Filters, type Removal, type StoredEvent, type VisitorRow, type VisitorSort,
} from "@/lib/portfolio-telemetry-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const eventLabels: Record<EventType, string> = {
  visit: "Visita",
  pageview: "Carga de página",
  section: "Consulta de sección",
  navigation: "Navegación",
  topology: "Topología 3D",
  theme: "Cambio de tema",
  action: "Acción",
  external: "Enlace externo",
  project: "Proyecto",
  contact: "Contacto",
};
const sectionLabels: Record<Section, string> = {
  inicio: "Inicio",
  perfil: "Perfil",
  habilidades: "Habilidades",
  experiencia: "Experiencia",
  proyectos: "Proyectos",
  contacto: "Contacto",
};
const orderLabels: Record<VisitorSort, string> = {
  ultima: "Última visita", primera: "Primera visita", visitas: "Más visitas", acciones: "Más interacciones",
};
const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const integer = new Intl.NumberFormat("es-ES");
const timestamp = new Intl.DateTimeFormat("es-ES", { dateStyle: "short", timeStyle: "medium", timeZone: "UTC" });
const baseHeaders = { ...DASHBOARD_HEADERS, "Content-Type": "text/html; charset=utf-8" };

const styles = `
  :root { color-scheme: light; --bg: #f5f2eb; --panel: #fffdf7; --text: #292521; --muted: #625a4f; --line: #cfc5b7; --accent: #913624; }
  @media (prefers-color-scheme: dark) { :root { color-scheme: dark; --bg: #151619; --panel: #1d1f24; --text: #f0ede7; --muted: #b6b4bd; --line: #3a3c45; --accent: #ffa18b; } }
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 1rem/1.5 system-ui, sans-serif; }
  .dashboard { width: min(100% - 2rem, 76rem); margin: 0 auto; padding: 2rem 0 4rem; }
  .dashboard h1 { font-size: clamp(2.5rem, 5vw, 4.5rem); line-height: 1.03; letter-spacing: -.075em; margin: .25rem 0; }
  .dashboard h2 { font-size: 1.2rem; margin: 0 0 .75rem; }
  .dashboard p { color: var(--muted); margin: .5rem 0; }
  .dashboard .eyebrow { color: var(--accent); font: 650 1rem/1.3 ui-monospace, monospace; text-transform: uppercase; }
  .dashboard form, .dashboard section { padding: clamp(1rem, 3vw, 1.5rem); border: 1px solid var(--line); border-radius: .75rem; background: var(--panel); min-width: 0; }
  .dashboard form { display: flex; flex-wrap: wrap; gap: .75rem; align-items: end; margin: 1.25rem 0; }
  .dashboard label { display: grid; gap: .25rem; }
  .dashboard input, .dashboard select, .dashboard button { padding: .5rem .65rem; min-height: 2.5rem; border: 1px solid var(--line); border-radius: .4rem; background: var(--bg); color: var(--text); font: inherit; }
  .dashboard button { color: var(--panel); background: var(--accent); border-color: var(--accent); cursor: pointer; }
  .dashboard a { color: var(--accent); padding: .5rem; }
  .dashboard :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .dashboard .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: .85rem; margin-bottom: .85rem; }
  .dashboard .metrics { display: flex; flex-wrap: wrap; gap: 1rem 2rem; margin: 0; }
  .dashboard .metrics dt { color: var(--muted); }
  .dashboard .metrics dd { margin: 0; font-size: 1.6rem; font-variant-numeric: tabular-nums; }
  .dashboard .scroll { overflow: auto; }
  .dashboard-table { width: 100%; border-collapse: collapse; text-align: left; }
  .dashboard-table th, .dashboard-table td { border-bottom: 1px solid var(--line); padding: .45rem .65rem .45rem 0; vertical-align: top; overflow-wrap: anywhere; }
  .dashboard-table tr:last-child td { border-bottom: 0; }
  .dashboard-table time, .dashboard-table .ip { white-space: nowrap; }
  .dashboard .rank { margin: 0; padding: 0; }
  .dashboard .rank > div { display: flex; justify-content: space-between; gap: .75rem; padding: .35rem 0; border-bottom: 1px solid var(--line); }
  .dashboard .rank > div:last-child { border-bottom: 0; }
  .dashboard .rank dt { overflow-wrap: anywhere; }
  .dashboard .rank dd { margin: 0; font-variant-numeric: tabular-nums; }
  .dashboard meter { width: clamp(3rem, 20vw, 12rem); height: 1rem; }
  .dashboard .notice { margin: 0 0 1rem; }
  .dashboard .history { margin-top: .85rem; }
  .dashboard table a { padding: .2rem; }
  .dashboard .visitors { margin-bottom: .85rem; }
  .dashboard .visitors code { overflow-wrap: anywhere; }
  .dashboard .visitors summary { color: var(--accent); cursor: pointer; min-width: 7rem; }
  .dashboard .visitors td:first-child { max-width: 15rem; }
  .dashboard :is(input, select) { max-width: 100%; }
  .dashboard .inline-form { padding: .3rem 0; border: 0; margin: .5rem 0; }
  .dashboard .danger { border: 1px solid var(--accent); padding-inline: .5rem; }
  .dashboard .pager { margin-block: .6rem; display: flex; flex-wrap: wrap; align-items: center; }
  .dashboard .remove-check { min-height: 1.25rem; width: 1.25rem; }
`;

function html(value: string) {
  return value.replace(/[&<>"']/g, (char) => entities[char]);
}

function utcDate(value: number) {
  return new Date(value).toISOString().slice(0, 10);
}

function dateParam(raw: string | null) {
  if (!raw) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return NaN;
  const value = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(value) && utcDate(value) === raw ? value : NaN;
}

function options<T extends string>(choices: readonly T[], labels: Record<T, string>, selected: T | null) {
  return choices.map((choice) => `<option value="${choice}"${choice === selected ? " selected" : ""}>${labels[choice]}</option>`).join("");
}

const csrfField = (csrf: string) => `<input type="hidden" name="csrf" value="${html(csrf)}">`;

function dashboardQuery(filters: Filters) {
  const params = new URLSearchParams({ from: utcDate(filters.from), to: utcDate(filters.until - DAY_MS), sort: filters.sort });
  if (filters.type) params.set("type", filters.type);
  if (filters.section) params.set("section", filters.section);
  if (filters.visitor) params.set("visitor", filters.visitor);
  if (filters.ip) params.set("ip", filters.ip);
  if (filters.visitorsPage > 1) params.set("vp", String(filters.visitorsPage));
  if (filters.eventsPage > 1) params.set("ep", String(filters.eventsPage));
  return params;
}

function pages(filters: Filters, which: "vp" | "ep", more: boolean) {
  const current = which === "vp" ? filters.visitorsPage : filters.eventsPage;
  if (!more && current === 1) return "";
  const params = dashboardQuery(filters);
  const href = (page: number) => {
    params.set(which, String(page));
    return html(`/interactions?${params}#${which === "vp" ? "visitantes" : "historico"}`);
  };
  return `<nav class="pager" aria-label="Paginación"><span>Página ${current}</span>
    ${current > 1 ? `<a href="${href(current - 1)}">Anterior</a>` : ""}${more ? `<a href="${href(current + 1)}">Siguiente</a>` : ""}</nav>`;
}

function removeButton(kind: "visitor" | "identified" | "all", csrf: string, label: string, uuid?: string) {
  return `<form class="inline-form" action="/interactions" method="post">
    ${csrfField(csrf)}<input type="hidden" name="kind" value="${kind}">
    ${uuid ? `<input type="hidden" name="visitor" value="${html(uuid)}">` : ""}
    <button class="danger">${label}</button></form>`;
}

function eventTime(value: number | null) {
  return value == null ? "Sin visita conservada" : `<time datetime="${new Date(value).toISOString()}">${timestamp.format(value)}</time>`;
}

function visitorTable(rows: VisitorRow[], filters: Filters, hasMore: boolean, csrf: string) {
  const detail = (row: VisitorRow) => `<details><summary>Desglose</summary>
    <p>Agente de usuario: ${html(row.userAgent ?? "No disponible")}</p>
    <p>Última actividad: ${eventTime(row.lastSeen)}</p>
    <h3>Eventos por tipo</h3><dl class="rank">${EVENT_TYPES.map(type =>
      `<div><dt>${eventLabels[type]}</dt><dd>${row.byType[type] ?? 0}</dd></div>`).join("")}</dl>
    <h3>Visualizaciones por sección</h3><dl class="rank">${SECTIONS.map(section =>
      `<div><dt>${sectionLabels[section]}</dt><dd>${row.bySection[section] ?? 0}</dd></div>`).join("")}</dl>
    ${removeButton("visitor", csrf, "Eliminar este visitante", row.uuid)}</details>`;
  const body = rows.map(row => `<tr data-visitor="${html(row.uuid)}">
    <td><code>${html(row.uuid)}</code><br><a href="/interactions?visitor=${html(row.uuid)}#historico">Histórico</a></td><td>${html(row.ip)}</td>
    <td>${eventTime(row.firstVisit)}<br>${eventTime(row.lastVisit)}</td>
    <td>${row.visits}</td><td>${row.actions}</td><td>${row.topology}</td><td>${detail(row)}</td>
    </tr>`).join("");
  return `<section id="visitantes" class="visitors"><h2>Resumen por visitante</h2>
    <p>Cada UUID representa un perfil de navegador. Los filtros seleccionan perfiles con eventos que coinciden; sus cifras cuentan todo lo conservado. El histórico anterior a los UUID sigue disponible sin atribución.</p>
    ${rows.length ? `<div class="scroll" tabindex="0" role="region" aria-label="Tabla resumen de visitantes"><table class="dashboard-table">
      <thead><tr>${["UUID", "Última IP", "Primera y última visita (UTC)", "Visitas", "Interacciones", "Mapa 3D", "Detalles"].map(label => `<th scope="col">${label}</th>`).join("")}</tr></thead>
      <tbody>${body}</tbody></table></div>` : "<p>No hay perfiles identificados que coincidan.</p>"}
    ${pages(filters, "vp", hasMore)}</section>`;
}

function filterForm(filters: Filters) {
  return `<form method="get" action="/interactions" aria-label="Filtrar interacciones">
    <label>Desde (UTC)<input type="date" name="from" value="${utcDate(filters.from)}"></label>
    <label>Hasta (UTC)<input type="date" name="to" value="${utcDate(filters.until - DAY_MS)}"></label>
    <label>Evento<select name="type"><option value="">Todos</option>${options(EVENT_TYPES, eventLabels, filters.type)}</select></label>
    <label>Sección<select name="section"><option value="">Todas</option>${options(SECTIONS, sectionLabels, filters.section)}</select></label>
    <label>UUID del visitante<input name="visitor" value="${html(filters.visitor ?? "")}" maxlength="36" autocomplete="off"></label>
    <label>Dirección IP<input name="ip" value="${html(filters.ip ?? "")}" maxlength="45" autocomplete="off" spellcheck="false"></label>
    <label>Orden de visitantes<select name="sort">${options(SORTS, orderLabels, filters.sort)}</select></label>
    <button type="submit">Aplicar filtros</button><a href="/interactions">Restablecer</a>
  </form>`;
}

function metrics({ visits, ips, events }: { visits: number; ips: number; events: number }) {
  return `<dl class="metrics">
    <div><dt>Visitas</dt><dd>${integer.format(visits)}</dd></div>
    <div><dt>Direcciones IP distintas</dt><dd>${integer.format(ips)}</dd></div>
    <div><dt>Eventos</dt><dd>${integer.format(events)}</dd></div>
  </dl>`;
}

function ranking<T extends { occurrences: number }>(rows: T[], label: (row: T) => string) {
  if (!rows.length) return "<p>No hay datos en el periodo seleccionado.</p>";
  return `<dl class="rank">${rows.map((row) => `<div><dt>${html(label(row))}</dt><dd>${integer.format(row.occurrences)}</dd></div>`).join("")}</dl>`;
}

function evolution(rows: DailyCounts[], from: number, until: number) {
  if (!rows.length) return "<p>No hay eventos en el periodo seleccionado.</p>";
  const indexed = new Map(rows.map((row) => [row.date, row]));
  const maximum = rows.reduce((max, row) => Math.max(max, row.events), 1);
  let body = "";
  for (let day = from; day < until; day += DAY_MS) {
    const date = utcDate(day);
    const events = indexed.get(date)?.events ?? 0;
    const visits = indexed.get(date)?.visits ?? 0;
    body += `<tr><th scope="row"><time datetime="${date}">${date}</time></th><td>${integer.format(visits)}</td><td>${integer.format(events)}</td><td><meter min="0" max="${maximum}" value="${events}" aria-label="Eventos el ${date}"></meter></td></tr>`;
  }
  return `<div class="scroll"><table class="dashboard-table" aria-label="Evolución diaria en UTC">
    <thead><tr><th scope="col">Día (UTC)</th><th scope="col">Visitas</th><th scope="col">Eventos</th><th scope="col">Volumen</th></tr></thead>
    <tbody>${body}</tbody></table></div>`;
}

function recentEvents(rows: StoredEvent[], csrf: string) {
  if (!rows.length) return "<p>No hay eventos en el periodo seleccionado.</p>";
  const body = rows.map((row) => `<tr><td><input class="remove-check" type="checkbox" name="ref" value="${html(row.eventRef)}" form="remove-events" aria-label="Marcar evento para eliminar"></td>
    <td>${row.visitorUuid ? `<a aria-label="Histórico de ${html(row.visitorUuid)}" href="/interactions?visitor=${html(row.visitorUuid)}#historico">${html(row.visitorUuid.slice(0, 8))}</a>` : "Sin UUID"}</td>
    <td class="ip">${html(row.ip)}</td><td>${eventTime(row.occurredAt)}</td>
    <td>${html(eventLabels[row.type] ?? row.type)}</td><td>${row.section ? html(sectionLabels[row.section] ?? row.section) : "—"}</td>
    <td>${html(row.path)}</td><td>${html(row.target ?? "—")}</td><td>${html(row.referer ?? "—")}</td><td>${html(row.userAgent ?? "—")}</td>
    </tr>`).join("");
  return `<div class="scroll" tabindex="0" role="region" aria-label="Tabla de últimos eventos"><table class="dashboard-table">
    <thead><tr>${["Eliminar", "Visitante", "IP", "Fecha (UTC)", "Evento", "Sección", "Ruta", "Elemento", "Origen de referencia", "Agente de usuario"].map((cell) => `<th scope="col">${cell}</th>`).join("")}</tr></thead>
    <tbody>${body}</tbody></table></div><form class="inline-form" id="remove-events" method="post" action="/interactions">${csrfField(csrf)}
      <input type="hidden" name="kind" value="events"><button class="danger">Revisar borrado de la selección</button></form>`;
}

function document(content: string, status = 200) {
  return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Interacciones · Portfolio</title><style>${styles}</style></head>
    <body><main class="dashboard"><header><p class="eyebrow">Uso privado</p><h1>Interacciones</h1><p>Fechas y horas en UTC.</p></header>${content}</main></body></html>`,
  { status, headers: baseHeaders });
}

const notFound = () => new Response("No encontrado", { status: 404, headers: DASHBOARD_HEADERS });
const privateRedirect = (cookie?: string) => {
  const headers = new Headers({ ...DASHBOARD_HEADERS, Location: "/interactions" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
};

function unavailable() {
  console.error("No se pudo acceder al panel de interacciones.");
  return document('<p role="alert">El panel no está disponible. Inténtalo más tarde.</p>', 503);
}

async function verifiedSession(headers: Headers) {
  try { return await dashboardSession(headers); }
  catch {
    console.error("No se pudo verificar la sesión de interacciones.");
    return null;
  }
}

export async function HEAD(request: Request) {
  const context = requestContext(request.headers);
  if (!context?.secure || !dashboardEnabled() || new URL(request.url).searchParams.has("q")) {
    return new Response(null, { status: 404, headers: baseHeaders });
  }
  const session = await verifiedSession(request.headers);
  return new Response(null, { status: session ? 200 : 404, headers: baseHeaders });
}

export async function GET(request: Request) {
  const context = requestContext(request.headers);
  if (!context?.secure || !dashboardEnabled()) return notFound();
  const keys = new URL(request.url).searchParams.getAll("q");
  if (keys.length) {
    try {
      const retry = await consumeRateLimit("dashboard-login", context.ip, 8, 120, 5 * 60_000);
      if (retry !== undefined) return notFound();
      const token = keys.length === 1 && await beginDashboardSession(keys[0]);
      if (!token) return notFound();
      const previous = await dashboardSession(request.headers);
      if (previous) await previous.revoke();
      return privateRedirect(sessionCookie(token));
    } catch {
      return notFound();
    }
  }
  const session = await verifiedSession(request.headers);
  if (!session) return notFound();
  try {
    return await renderDashboard(request, session.csrf);
  } catch {
    return unavailable();
  }
}

async function renderDashboard(request: Request, csrf: string) {
  const now = Date.now();
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const retention = getRetentionDays();
  const end = today + DAY_MS;
  const defaults: Filters = { from: end - Math.min(retention, 30) * DAY_MS, until: end, type: null, section: null,
    visitor: null, ip: null, sort: "ultima", visitorsPage: 1, eventsPage: 1 };
  const params = new URL(request.url).searchParams;
  const type = params.get("type") || null;
  const section = params.get("section") || null;
  const visitor = params.get("visitor")?.trim().toLowerCase() || null;
  const requestedIp = params.get("ip")?.trim();
  const ip = normalizeIp(requestedIp);
  const sort = (params.get("sort") || "ultima") as VisitorSort;
  const visitorsPage = Number(params.get("vp") || "1");
  const eventsPage = Number(params.get("ep") || "1");
  const from = dateParam(params.get("from"));
  const to = dateParam(params.get("to"));
  const until = (to ?? today) + DAY_MS;
  const start = from ?? until - (visitor ? retention : Math.min(retention, 30)) * DAY_MS;
  if (requestedIp && !ip) {
    return document(`${filterForm(defaults)}<p class="notice" role="alert">Introduce una dirección IPv4 o IPv6 válida.</p>`, 400);
  }
  if (!(start < until) || (type !== null && !isEventType(type)) || (section !== null && !isSection(section)) ||
      (visitor !== null && !isUuid(visitor)) || !SORTS.includes(sort) ||
      ![visitorsPage, eventsPage].every(page => Number.isSafeInteger(page) && page >= 1 && page <= 10_000)) {
    return document(`${filterForm(defaults)}<p class="notice" role="alert">Los filtros no son válidos. Comprueba el intervalo de fechas, el evento y la sección.</p>`, 400);
  }
  const filters: Filters = { from: start, until, type, section, visitor, ip: ip ?? null, sort, visitorsPage, eventsPage };
  const data = await readDashboard(filters, now);
  const firstDay = Math.max(start, Math.floor((now - retention * DAY_MS) / DAY_MS) * DAY_MS);
  return document(`${filterForm(filters)}
    <form class="inline-form" action="/interactions" method="post">${csrfField(csrf)}
      <input type="hidden" name="kind" value="logout"><button type="submit">Cerrar sesión</button></form>
    ${visitorTable(data.visitors, filters, data.hasMoreVisitors, csrf)}
    <div class="grid">
      <section><h2>Totales conservados</h2>${metrics(data.total)}<p>Retención: ${retention} días. Las IP distintas no equivalen a personas.</p></section>
      <section><h2>Periodo filtrado</h2>${metrics(data.period)}</section>
    </div>
    <div class="grid">
      <section><h2>Secciones más visitadas</h2>${ranking(data.sections, (row) => sectionLabels[row.section] ?? row.section)}</section>
      <section><h2>Interacciones más frecuentes</h2>${ranking(data.interactions, (row) => row.target ? `${eventLabels[row.type] ?? row.type} (${row.target})` : eventLabels[row.type] ?? row.type)}</section>
      <section><h2>Orígenes de referencia</h2>${ranking(data.referers, (row) => row.referer ?? "Directo / sin referencia externa")}</section>
    </div>
    <section><h2>Evolución temporal</h2>${evolution(data.daily, firstDay, Math.min(end, until))}</section>
    <section class="history" id="historico"><h2>Histórico de eventos</h2><p>Hasta ${EVENTS_PER_PAGE} registros por página, del más reciente al más antiguo.</p>
      ${recentEvents(data.latest, csrf)}${pages(filters, "ep", data.hasMoreEvents)}</section>
    <section><h2>Eliminar datos</h2><p>Las operaciones también actualizan el resumen.</p>
      ${removeButton("identified", csrf, "Vaciar resumen y eventos de visitantes identificados")}
      ${removeButton("all", csrf, "Vaciar toda la telemetría")}</section>`);
}

export async function POST(request: Request) {
  const context = requestContext(request.headers);
  if (!context?.secure || !dashboardEnabled() || new URL(request.url).searchParams.has("q")) return notFound();
  const session = await verifiedSession(request.headers);
  if (!session) return notFound();
  try {
    if (!sameOrigin(request.headers, context.origin, true)) {
      return document("<p>Origen no permitido.</p>", 403);
    }
    if (!/^application\/x-www-form-urlencoded\s*(?:;|$)/i.test(request.headers.get("content-type") ?? "")) {
      return document("<p>Formato de solicitud no válido.</p>", 415);
    }
    const body = await boundedText(request, 8_192);
    if ("status" in body) return document("<p>Solicitud no válida.</p>", body.status);
    const form = new URLSearchParams(body.text);
    const proof = form.get("csrf");
    if (!proof || !/^[0-9a-f]{64}$/.test(proof) || !safeEqual(proof, session.csrf)) {
      return document("<p>Solicitud no autorizada.</p>", 403);
    }
    if (form.get("kind") === "logout") {
      await session.revoke();
      return privateRedirect(sessionCookie(""));
    }
    return await removeInteractions(form, session.csrf);
  } catch {
    return unavailable();
  }
}

async function removeInteractions(form: URLSearchParams, csrf: string) {
  const kind = form.get("kind"), uuid = form.get("visitor");
  const refs = [...new Set(form.getAll("ref"))];
  let removal: Removal;
  let description: string;
  if (kind === "events" && refs.length > 0 && refs.length <= EVENTS_PER_PAGE &&
      refs.every(ref => /^legacy-[1-9]\d{0,18}$/.test(ref) || isUuid(ref.startsWith("visit-") ? ref.slice(6) : ref))) {
    removal = { kind, refs };
    description = refs.length === 1 ? "un evento" : `${refs.length} eventos`;
  } else if (kind === "visitor" && isUuid(uuid)) {
    removal = { kind, uuid };
    description = `el visitante ${uuid} y todo su histórico`;
  } else if (kind === "identified" || kind === "all") {
    removal = { kind };
    description = kind === "all" ? "todos los registros, incluidos los anteriores a los UUID" : "todos los visitantes identificados y sus eventos";
  } else {
    return document('<p role="alert">No hay una selección válida para borrar.</p><a href="/interactions">Volver</a>', 400);
  }
  if (form.get("confirm") === "yes") {
    await deleteEvents(removal);
    return privateRedirect();
  }
  return document(`<section><h2>Confirmar eliminación</h2><p>Se eliminarán ${html(description)}. Esta acción no se puede deshacer desde el panel.</p>
    <form method="post" action="/interactions">${csrfField(csrf)}<input type="hidden" name="confirm" value="yes"><input type="hidden" name="kind" value="${kind}">
      ${uuid && removal.kind === "visitor" ? `<input type="hidden" name="visitor" value="${html(uuid)}">` : ""}
      ${removal.kind === "events" ? refs.map(ref => `<input type="hidden" name="ref" value="${html(ref)}">`).join("") : ""}
      <button class="danger">Confirmar borrado definitivo</button><a href="/interactions">Cancelar</a>
    </form></section>`);
}
