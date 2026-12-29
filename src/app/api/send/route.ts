import { Resend } from "resend";

import { requestContext, sameOrigin } from "../../../lib/portfolio-telemetry-ingress.mjs";
import { boundedText } from "../../../lib/portfolio-telemetry-body.ts";
import { consumeRateLimit } from "../../../lib/portfolio-telemetry-db.ts";

export const runtime = "nodejs";
export const maxDuration = 15;

const MAX_BODY_BYTES = 24 * 1024;

const emailAddress = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function contactField(value: unknown, min: number, max: number): string | undefined {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  if (trimmed.length >= min && trimmed.length <= max) return trimmed;
}

function failure(status: number, error: string, retryAfter?: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return Response.json({ error }, { status, headers });
}

export async function POST(req: Request) {
  const context = requestContext(req.headers);
  if (!context) return failure(503, "El formulario no está disponible.");
  const canonical = process.env.PORTFOLIO_ORIGIN;
  if (!sameOrigin(req.headers, context.origin) || (canonical && context.origin !== canonical)) {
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

  let retry: number | undefined;
  try { retry = await consumeRateLimit("contact", context.ip, 3, 120, 60_000); }
  catch { return failure(503, "El formulario no está disponible."); }
  if (retry !== undefined) {
    return failure(429, "Demasiados intentos. Espera un momento antes de volver a intentarlo.", retry);
  }
  const text = await boundedText(req, MAX_BODY_BYTES);
  if ("status" in text) return text.status === 413 ? failure(413, "La solicitud es demasiado grande.") :
    failure(400, "Solicitud no válida.");
  let body: unknown;
  try {
    body = JSON.parse(text.text);
  } catch {
    return failure(400, "Solicitud no válida.");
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
    if (!error) return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // Do not expose provider errors or submitted content.
  }
  return failure(502, "No se pudo enviar el mensaje. Inténtalo de nuevo más tarde.");
}
