import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/send/route.ts";

const origin = "https://portfolio.example";
process.env.PORTFOLIO_SERVER_ACTIVE = "1";
process.env.PORTFOLIO_ORIGIN = origin;
process.env.CONTACT_FROM = "portfolio@example.com";
process.env.CONTACT_TO = "recipient@example.com";
process.env.RESEND_API_KEY = "unused-in-rejection-tests";

function send(body, ip, overrides = {}) {
  return POST(new Request("http://localhost:3000/api/send", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "x-portfolio-client-ip": ip,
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
