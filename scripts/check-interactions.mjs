import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../", import.meta.url));
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
const probeClosed = once(probe, "close");
probe.close();
await probeClosed;

const temporary = await mkdtemp(join(tmpdir(), "portfolio-interactions-"));
const dbPath = join(temporary, "interactions.sqlite");
const origin = `http://127.0.0.1:${port}`;
const key = randomBytes(32).toString("hex");
let child;
let logs = "";
let admin = "", csrf = "";
const agent = "Portfolio QA <b>HTML</b>";

async function start(proxyIp = "") {
  child = spawn(process.execPath, ["server.mjs"], {
    cwd: dir,
    env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", PORT: String(port), PORTFOLIO_HOST: "127.0.0.1",
      PORTFOLIO_ORIGIN: origin, TRUSTED_PROXY_IP: proxyIp, INTERACTIONS_DB_PATH: dbPath,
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
      reject(new Error(`El servidor terminó antes de iniciar: ${code ?? signal}.`));
    });
  });
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  await exited;
}

function request(path, options) {
  return fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(45_000), ...options });
}

function assertPrivate(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/i);
  assert.match(response.headers.get("x-robots-tag") ?? "", /\bnoindex\b/i);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
}

function capture(event, { cookie = "", ip = "198.51.100.71", source = origin, headers = {} } = {}) {
  const body = "choice" in event ? event : { eventId: randomUUID(), ...event };
  return request("/api/interactions", { method: "POST", headers: {
    "Content-Type": "application/json", Origin: source, Cookie: cookie, "User-Agent": agent,
    "X-Portfolio-Client-IP": "198.51.100.70", "X-Real-IP": ip, "X-Forwarded-For": "198.51.100.72", ...headers,
  }, body: JSON.stringify(body) });
}

async function enroll(cookie) {
  const reply = await capture({ choice: "on" }, { cookie });
  assert.equal(reply.status, 204);
  const header = reply.headers.get("set-cookie");
  if (cookie) { assert.equal(header, null); return cookie; }
  assert.match(header, /^__Host-portfolio-visitor=[a-f0-9-]{36}; Path=[/]; HttpOnly; Secure; SameSite=Lax; Max-Age=7776000$/);
  return header.split(";", 1)[0];
}

async function login() {
  const reply = await request(`/interactions?q=${key}`);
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

async function panel(path = "") {
  const response = await request(`/interactions${path}`, { headers: { Cookie: admin } });
  assertPrivate(response, 200);
  return response.text();
}

function adminPost(params, options = {}) {
  return request("/interactions", {
    method: "POST", headers: {
      "Content-Type": "application/x-www-form-urlencoded", Origin: origin, Cookie: admin, ...options,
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
  await start();
  assertPrivate(await request("/interactions", { headers: { "X-Portfolio-Dashboard": "1" } }), 404);
  assertPrivate(await request("/interactions?q=invalid"), 404);
  assertPrivate(await request("/interactions/no-existe"), 404);
  assert.equal((await request("/api/interactions")).status, 405);
  assert.equal((await capture({ type: "visit" }, { source: "https://example.net" })).status, 403);
  assert.equal((await capture({ type: "project", target: "no-autorizado" })).status, 400);
  assert.equal((await capture({ choice: "on" }, { headers: { "Sec-GPC": "1" } })).status, 403);
  assert.equal((await capture({ type: "visit" })).headers.get("set-cookie"), null);
  const a = await enroll(), b = await enroll();
  assert.notEqual(a, b);
  await enroll(a);
  const first = { type: "visit", path: "/privacidad", referrer: "https://example.org/a?omit=1" };
  const drag = { type: "topology", section: "habilidades", target: "arrastre", eventId: randomUUID() };
  const project = { type: "project", section: "proyectos", target: "ai-gate", eventId: randomUUID() };
  const section1 = { type: "section", section: "proyectos", eventId: randomUUID() };
  const section2 = { ...section1, eventId: randomUUID() };
  for (const [event, cookie] of [[first,a],[{ type:"visit" },a],[{ type:"visit" },b]]) {
    assert.equal((await capture(event, { cookie })).status, 204);
  }
  const concurrent = await Promise.all([drag, drag, project, section1, drag, section2, {type:"theme",target:"oscuro"}].map(event => capture(event, { cookie:a })));
  assert(concurrent.every(response => response.status === 204));
  assert.equal((await capture({ ...drag, eventId: randomUUID() }, { cookie: a, headers: { DNT: "1" } })).status, 204);
  inspect(db => {
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    const rows = db.prepare("SELECT ip, type, path, referer, visitor_uuid FROM interactions ORDER BY id").all();
    assert.equal(rows.length, 9);
    assert.equal(rows[0].visitor_uuid, null);
    assert(rows.slice(1).every(row => row.ip === "127.0.0.1"));
    assert.equal(rows[1].path, "/privacidad");
    assert.equal(rows[1].referer, "https://example.org");
    assert.equal(rows.filter(row => row.type === "topology").length, 1);
    db.prepare("UPDATE interactions SET occurred_at = occurred_at - 1860000 WHERE visitor_uuid = ?").run(uuid(a));
  });

  await stop();
  logs = "";
  await start("127.0.0.1");
  assert.equal((await capture({ type:"visit" }, { cookie:a, ip:"203.0.113.8" })).status, 204);
  let html = await login();
  assert(html.indexOf("Resumen por visitante") < html.indexOf("Histórico de eventos"));
  const row = visitorRow(html, uuid(a));
  assert.match(row, /203[.]0[.]113[.]8/);
  assert.match(row, /<td>2<[/]td><td>3<[/]td><td>1<[/]td>/);
  assert.match(row, /Proyectos<[/]dt><dd>2/);
  assert.match(row, /&lt;b&gt;HTML&lt;[/]b&gt;/);
  assert.match(visitorRow(html, uuid(b)), /127[.]0[.]0[.]1/);
  assert.doesNotMatch(html, /192[.]0[.]2[.]1|<b>HTML<[/]b>/);
  const projectPage = await panel(`?type=project&section=proyectos&visitor=${uuid(a)}&sort=visitas`);
  assert.match(projectPage, /ai-gate/);
  assert.doesNotMatch(projectPage, new RegExp(`data-visitor=\"${uuid(b)}\"`));
  assertPrivate(await adminPost([["kind","all"]], { Cookie: "" }), 404);
  assertPrivate(await adminPost([["kind","all"]], { Origin: "https://example.net" }), 403);
  assertPrivate(await adminPost([["kind","all"]], { Origin: "null", "Sec-Fetch-Site": "cross-site" }), 403);
  const badToken = await request("/interactions", { method:"POST", headers:{ Origin:origin, Cookie:admin },
    body:new URLSearchParams({ kind:"all", csrf:"0".repeat(64), confirm:"yes" }) });
  assertPrivate(badToken, 403);
  assert.equal((await capture({type:"project",section:"proyectos",target:"inspector-g"}, {cookie:`${a}; ${admin}`})).status, 204);
  assert.doesNotMatch(await panel(), /inspector-g/);
  const optedOut = await capture({ choice:"off" }, { cookie:b });
  assert.match(optedOut.headers.get("set-cookie"), /Max-Age=0$/);
  assert.equal((await capture({ type:"visit" })).headers.get("set-cookie"), null);
  const c = await enroll();
  assert.notEqual(c, b);
  assert.equal((await capture({type:"visit"}, {cookie:c})).status, 204);
  assert.equal((await capture({type:"topology",section:"inicio",target:"mapa"}, {cookie:c,headers:{"Sec-GPC":"1"}})).status, 204);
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
  assert.equal((await capture({type:"visit"}, {cookie:a})).status, 204);
  assert.match(visitorRow(await panel(),uuid(a)), /<td>1<[/]td><td>0<[/]td><td>0<[/]td>/);
  await remove("identified");
  html = await panel();
  assert.doesNotMatch(html, /data-visitor=/);
  assert.match(html, /Legacy visible/);
  await remove("all");
  await stop();
  logs = "";
  await start();
  html = await login();
  assert.doesNotMatch(html, /data-visitor=|Legacy visible|ai-gate/);
  for (let attempt = 0; attempt < 8; attempt++) assertPrivate(await request("/interactions?q=invalid"), 404);
  assertPrivate(await request(`/interactions?q=${key}`), 404);
  console.log("Interacciones: migración, UUID, privacidad, sesión, IP, concurrencia, filtros, CSRF, borrado y reinicio verificados.");
} finally {
  await stop();
  await rm(temporary, { recursive: true, force: true });
}
