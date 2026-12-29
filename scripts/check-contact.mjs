import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { POST } from "../src/app/api/send/route.ts";
import { testDatabaseUrl } from "./test-database.mjs";

const origin = "https://portfolio.example";
process.env.VERCEL = "";
process.env.INTERACTIONS_DATABASE_URL = testDatabaseUrl();
process.env.PORTFOLIO_SERVER_ACTIVE = "1";
process.env.PORTFOLIO_ORIGIN = origin;
process.env.CONTACT_FROM = "portfolio@example.com";
process.env.CONTACT_TO = "recipient@example.com";
process.env.RESEND_API_KEY = "re_test_contact";
const runIp = randomBytes(2).toString("hex");

function send(body, ip, overrides = {}) {
  return POST(new Request("http://localhost:3000/api/send", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "x-portfolio-client-ip": ip ? `2001:db8:${runIp}::${ip.split(".").at(-1)}` : "",
      "x-portfolio-site-origin": origin,
      ...overrides,
    },
    body,
  }));
}

const invalid = JSON.stringify({
  fullName: "Nombre privado",
  email: "persona@example.com",
  message: "   corta   ",
});

test("refuses requests not passed through the server ingress", async () => {
  assert.equal((await send(invalid, "")).status, 503);
});

test("requires the configured origin regardless of the forwarded host", async () => {
  const response = await send(invalid, "192.0.2.1", {
    origin: "https://other.example",
    "x-forwarded-host": "other.example",
  });
  assert.equal(response.status, 403);
});

test("rejects oversized payloads even without Content-Length", async () => {
  const response = await send(JSON.stringify({ message: "x".repeat(25 * 1024) }), "192.0.2.2");
  assert.equal(response.status, 413);
});

test("validates trimmed fields without echoing the submitted values", async () => {
  const response = await send(invalid, "192.0.2.3");
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Revisa el nombre, el correo y el mensaje." });
});

test("limits attempts by the server-set client address, not forwarding headers", async () => {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await send("{", "192.0.2.4", { "x-forwarded-for": `198.51.100.${attempt}` });
    assert.equal(response.status, attempt <= 3 ? 400 : 429);
    if (attempt === 4) assert.ok(Number(response.headers.get("retry-after")) > 0);
  }
  assert.equal((await send("{", "192.0.2.5")).status, 400);
});

test("sends a plain-text message and does not expose a provider rejection", async (t) => {
  const received = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    received.push({ path: req.url, method: req.method, email: JSON.parse(raw) });
    const reject = received.length > 1;
    res.writeHead(reject ? 422 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reject ? { name: "validation_error", message: "private provider detail" } : { id: "email-test" }));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const previous = process.env.RESEND_BASE_URL;
  process.env.RESEND_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    if (previous === undefined) delete process.env.RESEND_BASE_URL;
    else process.env.RESEND_BASE_URL = previous;
    const closed = once(server, "close");
    server.close();
    await closed;
  });

  const body = JSON.stringify({ fullName: "Nombre de prueba", email: "reply@example.com", message: "Mensaje para comprobar el envío." });
  const sent = await send(body, "192.0.2.6");
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { ok: true });
  assert.deepEqual(received[0], { path: "/emails", method: "POST", email: {
    from: "portfolio@example.com", to: ["recipient@example.com"], reply_to: "reply@example.com",
    subject: "Nuevo mensaje del portafolio",
    text: "Nombre: Nombre de prueba\nCorreo: reply@example.com\n\nMensaje para comprobar el envío.",
  } });

  const rejected = await send(body, "192.0.2.6");
  assert.equal(rejected.status, 502);
  assert.doesNotMatch(await rejected.text(), /private provider detail/);
});
