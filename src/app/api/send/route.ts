import { isIP } from "node:net";
import { Resend } from "resend";

import { CLIENT_IP_HEADER } from "../../../lib/portfolio-telemetry-ingress.mjs";

const MAX_BODY_BYTES = 24 * 1024;
const MAX_TRACKED_CLIENTS = 4096;
const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimit = new Map<string, { count: number; resetAt: number }>();

const emailAddress = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function contactField(value: unknown, min: number, max: number): string | undefined {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  if (trimmed.length >= min && trimmed.length <= max) return trimmed;
}

function retryAfter(ip: string): number | undefined {
  const now = Date.now();
  for (const [key, entry] of rateLimit) {
    if (entry.resetAt > now) break;
    rateLimit.delete(key);
  }

  const entry = rateLimit.get(ip);
  if (entry) {
    if (entry.count >= RATE_LIMIT_MAX) return Math.ceil((entry.resetAt - now) / 1000);
    entry.count++;
  } else {
    if (rateLimit.size >= MAX_TRACKED_CLIENTS) {
      const oldest = rateLimit.values().next().value!;
      return Math.ceil((oldest.resetAt - now) / 1000);
    }
    rateLimit.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  }
}

function failure(status: number, error: string, headers?: HeadersInit) {
  return Response.json({ error }, { status, headers });
}

export async function POST(req: Request) {
  const clientIp = req.headers.get(CLIENT_IP_HEADER) ?? "";
  if (process.env.PORTFOLIO_SERVER_ACTIVE !== "1" || !isIP(clientIp)) {
    return failure(503, "El formulario no está disponible.");
  }
  const origin = process.env.PORTFOLIO_ORIGIN;
  if (!origin || req.headers.get("origin") !== origin) {
    return failure(403, "Origen no permitido.");
  }

  const from = process.env.CONTACT_FROM?.trim();
  const to = process.env.CONTACT_TO?.trim();
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!from || !to || !apiKey) return failure(503, "El formulario no está disponible.");

  if (req.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return failure(415, "Formato de solicitud no válido.");
  }
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) {
    return failure(413, "La solicitud es demasiado grande.");
  }

  const retry = retryAfter(clientIp);
  if (retry !== undefined) {
    return failure(429, "Demasiados intentos. Espera un momento antes de volver a intentarlo.", {
      "Retry-After": String(retry),
    });
  }

  if (!req.body) return failure(400, "Solicitud no válida.");
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body: unknown;
  try {
    let bytes = 0;
    let json = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return failure(413, "La solicitud es demasiado grande.");
      }
      json += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(json + decoder.decode());
  } catch {
    return failure(400, "Solicitud no válida.");
  } finally {
    reader.releaseLock();
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return failure(400, "Solicitud no válida.");
  }
  const fields = body as Record<string, unknown>;
  const fullName = contactField(fields.fullName, 2, 100);
  const email = contactField(fields.email, 1, 254);
  const message = contactField(fields.message, 10, 3000);
  if (!fullName || !email || !emailAddress.test(email) || email.indexOf("@") > 64 || !message) {
    return failure(400, "Revisa el nombre, el correo y el mensaje.");
  }

  try {
    const { error } = await new Resend(apiKey).emails.send({
      from,
      to: [to],
      replyTo: email,
      subject: "Nuevo mensaje del portafolio",
      text: `Nombre: ${fullName}\nCorreo: ${email}\n\n${message}`,
    });
    if (!error) return Response.json({ ok: true });
  } catch {
    // Do not expose provider errors or submitted content.
  }
  return failure(502, "No se pudo enviar el mensaje. Inténtalo de nuevo más tarde.");
}
