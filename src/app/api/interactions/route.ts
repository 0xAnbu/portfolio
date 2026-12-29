import { randomUUID } from "node:crypto";
import { dashboardSession } from "@/lib/portfolio-dashboard-session";
import { parseEvent } from "@/lib/portfolio-telemetry-events";
import { privacyRequested, requestContext, sameOrigin, telemetryUserAgent, visitorCookie, visitorFromRequest } from "@/lib/portfolio-telemetry-ingress.mjs";
import { boundedText } from "@/lib/portfolio-telemetry-body";
import { consumeRateLimit } from "@/lib/portfolio-telemetry-db";
import { saveEvent } from "@/lib/portfolio-telemetry-store";

export const runtime = "nodejs";
export const maxDuration = 10;

const MAX_BYTES = 1024;
const WINDOW_MS = 60_000;

function reply(status: number, retryAfter?: number, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}

export async function POST(request: Request) {
  const context = requestContext(request.headers);
  if (!context) return reply(503);
  const { ip, origin, secure } = context;
  if (!sameOrigin(request.headers, origin)) return reply(403);
  if (privacyRequested(request.headers)) return reply(204);
  if (!/^application\/json\s*(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  const body = await boundedText(request, MAX_BYTES);
  if ("status" in body) return reply(body.status);
  let value: unknown;
  try { value = JSON.parse(body.text); }
  catch { return reply(400); }

  const event = parseEvent(value, origin);
  if (!event) return reply(400);

  try {
    if (secure && await dashboardSession(request.headers)) return reply(204);
    const retry = await consumeRateLimit("telemetry", ip, 90, 2_400, WINDOW_MS);
    if (retry !== undefined) return reply(429, retry);
    const visitor = visitorFromRequest(request.headers, secure);
    const savedVisitor = await saveEvent({
      ...event,
      visitorUuid: visitor ?? randomUUID(),
      ip,
      occurredAt: Date.now(),
      userAgent: telemetryUserAgent(request.headers.get("user-agent")),
    });
    return reply(204, undefined, visitor ? undefined : visitorCookie(savedVisitor, secure));
  } catch {
    console.error("No se pudo guardar la interacción.");
    return reply(503);
  }
}
