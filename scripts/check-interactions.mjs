import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { testDatabaseUrl } from "./test-database.mjs";

const dir = fileURLToPath(new URL("../", import.meta.url));
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
const probeClosed = once(probe, "close");
probe.close();
await probeClosed;

const temporary = await mkdtemp(join(tmpdir(), "portfolio-interactions-"));
const dbPath = join(temporary, "interactions.sqlite");
const databaseUrl = testDatabaseUrl();
const postgres = new pg.Pool({ connectionString: databaseUrl, allowExitOnIdle: true });
const origin = `http://127.0.0.1:${port}`;
const alternateHost = "portfolio.example.test";
const alternateOrigin = `https://${alternateHost}`;
const proxyHeaders = { Host: alternateHost, "X-Forwarded-Proto": "https" };
const key = randomBytes(32).toString("hex");
const dev = process.argv.includes("--dev");
let child;
let logs = "";
let browserOrigin = origin;
let admin = "", csrf = "";
const agent = "Portfolio QA <b>HTML</b>";

async function start(proxyIp = "", url = databaseUrl) {
  browserOrigin = proxyIp ? `https://127.0.0.1:${port}` : origin;
  const args = dev ? ["--env-file-if-exists=.env.local", "server.mjs", "--dev"] : ["server.mjs"];
  child = spawn(process.execPath, args, {
    cwd: dir,
    env: { ...process.env, VERCEL: "", NODE_ENV: dev ? "development" : "production", NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port), PORTFOLIO_HOST: "127.0.0.1", PORTFOLIO_ORIGIN: origin,
      TRUSTED_PROXY_IP: proxyIp, INTERACTIONS_DATABASE_URL: url,
      INTERACTIONS_RETENTION_DAYS: "30", INTERACTIONS_DASHBOARD_KEY: key },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("El servidor no inició en 30 segundos.")), 30_000);
    function record(chunk) {
      logs = (logs + chunk).slice(-20_000);
      if (logs.includes(`Portfolio en 127.0.0.1:${port}`)) {
        clearTimeout(timer);
        resolve();
      }
    }
    child.stdout.on("data", record);
    child.stderr.on("data", record);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`El servidor terminó antes de iniciar: ${code ?? signal}.\n${logs.replaceAll(key, "<oculta>")}`));
    });
  });
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  await exited;
}

async function requestViaProxy(path, options) {
  // Node's fetch always sends the URL host. Use HTTP directly to model
  // the public Host forwarded by a proxy to the loopback backend.
  const body = options.body?.toString();
  const headers = { ...options.headers };
  if (body !== undefined) {
    headers["Content-Length"] = Buffer.byteLength(body);
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const response = await new Promise((resolve, reject) => {
    const req = httpRequest(origin + path, { method: options.method, headers, signal: AbortSignal.timeout(10_000) }, resolve);
    req.once("error", reject);
    req.end(body);
  });
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  const resultHeaders = new Headers();
  for (let i = 0; i < response.rawHeaders.length; i += 2) {
    resultHeaders.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
  }
  return new Response(chunks.length ? Buffer.concat(chunks) : null, { status: response.statusCode, headers: resultHeaders });
}

function request(path, options) {
  if (browserOrigin !== origin) {
    options = { ...options, headers: { "X-Forwarded-Proto": "https", ...options?.headers } };
  }
  if (options?.headers?.Host) return requestViaProxy(path, options);
  return fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(45_000), ...options });
}

function assertPrivate(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/i);
  assert.match(response.headers.get("x-robots-tag") ?? "", /\bnoindex\b/i);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
}

function capture(event, { cookie = "", ip = "198.51.100.71", source = browserOrigin, headers = {} } = {}) {
  const body = { eventId: randomUUID(), ...event };
  return request("/api/interactions", { method: "POST", headers: {
    "Content-Type": "application/json", Origin: source, Cookie: cookie, "User-Agent": agent,
    "X-Portfolio-Client-IP": "198.51.100.70", "X-Real-IP": ip, "X-Forwarded-For": "198.51.100.72", ...headers,
  }, body: JSON.stringify(body) });
}

async function pageLoad({ cookie = "", ip = "198.51.100.71", headers = {} } = {}) {
  const reply = await request("/", { headers: {
    Accept: "text/html", Cookie: cookie, "User-Agent": agent, "X-Real-IP": ip, ...headers,
  } });
  assert.equal(reply.status, 200);
  return { headers: reply.headers, html: await reply.text() };
}

function visitorCookie(response, secure = true) {
  const header = response.headers.get("set-cookie");
  assert.match(header, secure
    ? /^__Host-portfolio-visitor=[a-f0-9-]{36}; Path=[/]; HttpOnly; Secure; SameSite=Lax; Max-Age=7776000$/
    : /^portfolio-visitor=[a-f0-9-]{36}; Path=[/]; HttpOnly; SameSite=Lax; Max-Age=7776000$/);
  return header.split(";", 1)[0];
}

async function login() {
  const reply = await authenticate(key);
  assertPrivate(reply, 303);
  assert.equal(reply.headers.get("location"), "/interactions");
  const cookie = reply.headers.get("set-cookie");
  assert.match(cookie, /; Path=[/]; HttpOnly; Secure; SameSite=Lax;/);
  admin = cookie.split(";", 1)[0];
  const page = await panel();
  csrf = page.match(/name="csrf" value="([a-f0-9]{64})"/)[1];
  assert(!page.includes(key) && !logs.includes(key));
  return page;
}


function authenticate(proof, headers = {}) {
  return request(`/interactions?${new URLSearchParams({ q: proof })}`, { headers });
}
async function panel(path = "") {
  const response = await request(`/interactions${path}`, { headers: { Cookie: admin } });
  assertPrivate(response, 200);
  return response.text();
}

function adminPost(params, options = {}) {
  return request("/interactions", {
    method: "POST", headers: {
      "Content-Type": "application/x-www-form-urlencoded", Origin: browserOrigin, Cookie: admin, ...options,
    }, body: new URLSearchParams([["csrf", csrf], ...params]),
  });
}

function inspect(callback) {
  const db = new DatabaseSync(dbPath);
  try { return callback(db); } finally { db.close(); }
}

function uuid(cookie) { return cookie.split("=")[1]; }
function visitorRow(html, id) { return html.match(new RegExp(`<tr data-visitor="${id}">([^]*?)</tr>`))?.[1]; }

async function remove(kind, args = []) {
  const fields = [["kind", kind], ...args];
  const review = await adminPost(fields);
  assertPrivate(review, 200);
  assert.match(await review.text(), /Confirmar borrado definitivo/);
  assertPrivate(await adminPost([...fields, ["confirm", "yes"]]), 303);
}

try {
  inspect(db => {
    db.exec(`CREATE TABLE interactions (id INTEGER PRIMARY KEY, ip TEXT NOT NULL, occurred_at INTEGER NOT NULL,
      type TEXT NOT NULL, path TEXT NOT NULL, section TEXT, target TEXT, user_agent TEXT, referer TEXT) STRICT;
      PRAGMA user_version=1;`);
    const seed = db.prepare("INSERT INTO interactions (ip, occurred_at, type, path, user_agent) VALUES (?, ?, 'visit', '/', ?)");
    seed.run("192.0.2.2", Date.now(), "Legacy visible");
    seed.run("192.0.2.1", Date.now() - 31 * 86_400_000, "Legacy expirado");
  });
  const migrate = (script, args = []) => execFileSync(process.execPath, [`scripts/${script}`, ...args], {
    cwd: dir, env: { ...process.env, INTERACTIONS_DATABASE_URL: databaseUrl }, encoding: "utf8",
  });
  assert.match(migrate("migrate.mjs"), /Migraciones aplicadas: \d+/);
  assert.match(migrate("migrate-sqlite.mjs", [dbPath]), /2 interacciones y 0 recibos/);
  assert.match(migrate("migrate-sqlite.mjs", [dbPath]), /no se modificaron datos/);
  await start();
  const unauthenticated = await request("/interactions", { headers: { "X-Portfolio-Dashboard": "1" } });
  assertPrivate(unauthenticated, 404);
  assert.doesNotMatch(await unauthenticated.text(), /Legacy visible|Histórico de eventos|Acceso de administración/);
  assertPrivate(await request("/interactions?q=invalid"), 404);
  assertPrivate(await request("/interactions", { method: "HEAD" }), 404);
  assertPrivate(await request(`/interactions?q=${key}&q=${key}`), 404);
  assertPrivate(await request(`/interactions?q=${key}`, { method: "HEAD" }), 404);
  assertPrivate(await request("/interactions", {
    method: "POST", headers: { Origin: origin }, body: new URLSearchParams({ kind: "login", key }),
  }), 404);
  assertPrivate(await request("/interactions/no-existe"), 404);
  assert.equal((await request("/api/interactions")).status, 405);
  const theme = { type: "theme", target: "oscuro" };
  assert.equal((await capture(theme, { source: "https://example.net" })).status, 403);
  assert.equal((await capture(theme, { source: alternateOrigin, headers: proxyHeaders })).status, 403);
  assert.equal((await capture(theme, { source: alternateOrigin,
    headers: { "X-Portfolio-Site-Origin": alternateOrigin },
  })).status, 403);
  assert.equal((await capture({ type: "project", target: "no-autorizado" })).status, 400);
  const home = await pageLoad({ headers: { Referer: "https://example.org/a?omit=1" } });
  assert.equal(home.headers.get("set-cookie"), null);
  assert.match(home.html, /Javier Palacios/);
  assert.equal((await postgres.query("SELECT count(*)::int AS n FROM interactions WHERE visitor_uuid IS NOT NULL")).rows[0].n, 0,
    "Servir HTML no debe registrar visitas");
  assert.equal((await pageLoad({ headers: { "Sec-Purpose": "prefetch" } })).headers.get("set-cookie"), null);
  const visit = { type: "visit", eventId: randomUUID(), referer: "https://example.org/a?omit=1" };
  const first = await capture(visit);
  assert.equal(first.status, 204);
  const a = visitorCookie(first);
  assert.equal(visitorCookie(await capture(visit)), a, "El reintento sin cookie recupera el mismo visitante");
  const b = visitorCookie(await capture({ type: "visit" }));
  assert.notEqual(a, b);
  assert.equal((await capture({ type: "visit" }, { cookie: b })).headers.get("set-cookie"), null);
  const drag = { type: "topology", section: "habilidades", target: "arrastre", eventId: randomUUID() };
  const project = { type: "project", section: "proyectos", target: "ai-gate", eventId: randomUUID() };
  const section1 = { type: "section", section: "proyectos", eventId: randomUUID() };
  const section2 = { ...section1, eventId: randomUUID() };
  const concurrent = await Promise.all([drag, drag, project, section1, drag, section2, {type:"theme",target:"oscuro"}].map(event => capture(event, { cookie:a })));
  assert(concurrent.every(response => response.status === 204));
  const { rows } = await postgres.query("SELECT ip, type, path, referer, visitor_uuid FROM interactions ORDER BY id");
  assert.equal(rows.length, 9);
  assert.equal(rows[0].visitor_uuid, null);
  assert(rows.slice(1).every(row => row.ip === "127.0.0.1"));
  assert.equal(rows[1].path, "/");
  assert.equal(rows[1].referer, "https://example.org");
  assert.equal(rows.filter(row => row.type === "topology").length, 1);
  assert.equal(rows.filter(row => row.type === "pageview").length, 1);
  await postgres.query("UPDATE interactions SET occurred_at = occurred_at - 1860000 WHERE visitor_uuid = $1", [uuid(a)]);

  await stop();
  logs = "";
  await start("127.0.0.1");
  // The trusted TLS proxy preserves Host when a different public name is used.
  const alternateVisitor = visitorCookie(await capture({ type: "visit" }, { source: alternateOrigin, headers: proxyHeaders }));
  assert.equal((await capture(theme, { source: origin, headers: proxyHeaders })).status, 403);
  const insecure = { Host: alternateHost, "X-Forwarded-Proto": "http" };
  const browserHeaders = { ...insecure, "Sec-GPC": "1", DNT: "1" };
  const blockedVisit = await capture({ type: "visit" }, { source: `http://${alternateHost}`, headers: browserHeaders });
  assert.equal(blockedVisit.status, 204);
  assert.equal(blockedVisit.headers.get("set-cookie"), null);
  const httpVisitor = visitorCookie(await capture({ type: "visit" }, { source: `http://${alternateHost}`, headers: insecure }), false);
  const hostAction = { type: "theme", target: "claro", eventId: randomUUID() };
  assert.equal((await capture(hostAction, {
    cookie: httpVisitor, source: `http://${alternateHost}`, headers: insecure,
  })).status, 204);
  const isolated = { type: "theme", target: "oscuro", eventId: randomUUID() };
  const isolation = await capture(isolated, { cookie: httpVisitor, source: alternateOrigin, headers: proxyHeaders });
  const isolatedVisitor = visitorCookie(isolation);
  assert.notEqual(uuid(isolatedVisitor), uuid(httpVisitor), "HTTPS no debe aceptar la cookie de visitante HTTP");
  const insecureLogin = await authenticate(key, insecure);
  assertPrivate(insecureLogin, 404);
  assert.equal(insecureLogin.headers.get("set-cookie"), null);
  const insecureHome = await pageLoad({ cookie: httpVisitor, headers: insecure });
  assert.equal(insecureHome.headers.get("set-cookie"), null);
  assertPrivate(await request("/interactions", { headers: proxyHeaders }), 404);
  const remoteLogin = await authenticate(key, proxyHeaders);
  assertPrivate(remoteLogin, 303);
  const remoteCookie = remoteLogin.headers.get("set-cookie").split(";", 1)[0];
  const remotePanel = await request("/interactions", { headers: { ...proxyHeaders, Cookie: remoteCookie } });
  assertPrivate(remotePanel, 200);
  const remoteHtml = await remotePanel.text();
  assert(visitorRow(remoteHtml, uuid(alternateVisitor)), "La visita HTTPS no apareció en el panel");
  assert(visitorRow(remoteHtml, uuid(httpVisitor)), "La visita HTTP no apareció en el panel");
  assert(remoteHtml.includes(hostAction.eventId), "La interacción desde el host no apareció en el panel");
  assert.match(visitorRow(remoteHtml, uuid(isolatedVisitor)), /<td>1<[/]td><td>1<[/]td>/);
  const remoteCsrf = remoteHtml.match(/name="csrf" value="([a-f0-9]{64})"/)[1];
  for (const [source, status] of [[origin, 403], [alternateOrigin, 200]]) {
    const review = await request("/interactions", { method: "POST",
      headers: { ...proxyHeaders, Cookie: remoteCookie, Origin: source },
      body: new URLSearchParams({ kind: "visitor", visitor: uuid(alternateVisitor), csrf: remoteCsrf }),
    });
    assertPrivate(review, status);
  }
  await capture({ type: "visit" }, { cookie: a, ip: "203.0.113.8" });
  let html = await login();
  assert(html.indexOf("Resumen por visitante") < html.indexOf("Histórico de eventos"));
  const row = visitorRow(html, uuid(a));
  assert.match(row, /203[.]0[.]113[.]8/);
  assert.match(row, /<td>2<[/]td><td>3<[/]td><td>1<[/]td>/);
  assert.match(row, /Proyectos<[/]dt><dd>2/);
  assert.match(row, /&lt;b&gt;HTML&lt;[/]b&gt;/);
  assert.match(visitorRow(html, uuid(b)), /127[.]0[.]0[.]1/);
  assert.equal((await capture({ type: "visit" }, { cookie: a, ip: "2001:db8::8" })).status, 204);
  assert.doesNotMatch(html, /192[.]0[.]2[.]1|<b>HTML<[/]b>/);
  const projectPage = await panel(`?type=project&section=proyectos&visitor=${uuid(a)}&sort=visitas&ip=127.0.0.1`);
  assert.match(projectPage, /ai-gate/);
  assert.doesNotMatch(projectPage, new RegExp(`data-visitor=\"${uuid(b)}\"`));
  assert.doesNotMatch(await panel("?type=project&ip=203.0.113.8"), /ai-gate/);
  const ipv6Page = await panel("?ip=%202001:0DB8:0:0:0:0:0:8%20");
  assert.match(ipv6Page, /name="ip" value="2001:db8::8"/);
  assert.match(visitorRow(ipv6Page, uuid(a)), /2001:db8::8/);
  assert.doesNotMatch(ipv6Page, /Legacy visible|ai-gate/);
  assert.match(await panel("?ip=192.0.2.2"), /Legacy visible/);
  assert.match(await panel("?ip=2001:db8::8&ep=2"), /href="[^"]*ip=2001%3Adb8%3A%3A8[^"]*#historico">Anterior/);
  assertPrivate(await request("/interactions?ip=127.0.0.1"), 404);
  assertPrivate(await request("/interactions?ip=127.0.0", { headers: { Cookie: admin } }), 400);
  assertPrivate(await adminPost([["kind","all"]], { Cookie: "" }), 404);
  assertPrivate(await adminPost([["kind","all"]], { Origin: "https://example.net" }), 403);
  assertPrivate(await adminPost([["kind","all"]], { Origin: "null", "Sec-Fetch-Site": "cross-site" }), 403);
  const badToken = await request("/interactions", { method:"POST", headers:{ Origin:browserOrigin, Cookie:admin },
    body:new URLSearchParams({ kind:"all", csrf:"0".repeat(64), confirm:"yes" }) });
  assertPrivate(badToken, 403);
  assert.equal((await capture({type:"project",section:"proyectos",target:"inspector-g"}, {cookie:`${a}; ${admin}`})).status, 204);
  assert.doesNotMatch(await panel(), /inspector-g/);
  assert.equal((await capture({ type: "visit" }, { cookie: admin })).headers.get("set-cookie"), null);
  const c = visitorCookie(await capture({ type: "visit" }));
  assert.notEqual(c, b);
  assert.match(visitorRow(await panel(), uuid(c)), /<td>1<[/]td><td>0<[/]td><td>0<[/]td>/);

  const single = [["kind","events"],["ref",drag.eventId]];
  assertPrivate(await adminPost(single, { Origin:"null", "Sec-Fetch-Site":"same-origin" }), 200);
  assert.match(await panel(), new RegExp(`value=\"${drag.eventId}\"`));
  await remove("events", [["ref",drag.eventId]]);
  assert.equal((await capture(drag, {cookie:a})).status, 204);
  assert.doesNotMatch(await panel(), new RegExp(`value=\"${drag.eventId}\"`));
  await remove("events", [["ref",section1.eventId],["ref",section2.eventId]]);
  html = await panel();
  assert.match(visitorRow(html, uuid(a)), /Proyectos<[/]dt><dd>0/);
  await remove("visitor", [["visitor",uuid(a)]]);
  assert.equal(visitorRow(await panel(),uuid(a)), undefined);
  await capture({ type: "visit" }, { cookie: a });
  assert.match(visitorRow(await panel(),uuid(a)), /<td>1<[/]td><td>0<[/]td><td>0<[/]td>/);
  await remove("identified");
  html = await panel();
  assert.doesNotMatch(html, /data-visitor=/);
  const logout = await adminPost([["kind", "logout"]]);
  assertPrivate(logout, 303);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  assertPrivate(await request("/interactions", { headers: { Cookie: admin } }), 404);
  await login();
  assert.match(html, /Legacy visible/);
  await remove("all");
  await stop();
  logs = "";
  await start("127.0.0.1");
  // La sesión y el borrado se observan después de reiniciar el proceso.
  html = await panel();
  assert.doesNotMatch(html, /data-visitor=|Legacy visible|ai-gate/);
  await postgres.query("UPDATE interaction_sessions SET expires_at = now() - INTERVAL '1 second'");
  assertPrivate(await request("/interactions", { headers: { Cookie: admin } }), 404);
  // El límite de autenticación no se distingue de un 404 y sobrevive al reinicio.
  const attacker = { "X-Real-IP": "198.51.100.91" };
  for (let attempt = 0; attempt < 8; attempt++) assertPrivate(await authenticate("invalid", attacker), 404);
  assertPrivate(await authenticate(key, attacker), 404);
  assertPrivate(await authenticate(key, { "X-Real-IP": "198.51.100.92" }), 303);
  await stop();
  logs = "";
  await start("127.0.0.1");
  assertPrivate(await authenticate(key, attacker), 404);
  await stop();
  logs = "";
  await start("", "postgresql://127.0.0.1:1/portfolio_test_unavailable");
  assert.match((await pageLoad()).html, /Javier Palacios/);
  assert.equal((await capture({ type: "visit" })).status, 503);
  assertPrivate(await authenticate(key), 404);
  const forged = { Cookie: `__Host-portfolio-interactions=${"0".repeat(64)}` };
  for (const method of ["GET", "HEAD", "POST"]) {
    assertPrivate(await request("/interactions", { method, headers: forged }), 404);
  }
  console.log(`Interacciones (${dev ? "dev" : "producción"}): HTML sin escritura, HTTP/HTTPS, sesión revocable, CSRF, privacidad, UUID, rate limit, concurrencia, migración, filtros, borrado y reinicio verificados.`);
} finally {
  await stop();
  await postgres.end();
  await rm(temporary, { recursive: true, force: true });
}
