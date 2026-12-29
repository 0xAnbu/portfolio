import { isIP } from "node:net";
import { parseEvent } from "@/lib/portfolio-telemetry-events";
import { analyticsBlocked, CLIENT_IP_HEADER, createRateLimit, SITE_ORIGIN_HEADER, telemetryUserAgent, visitorFromRequest } from "@/lib/portfolio-telemetry-ingress.mjs";
import { boundedText } from "@/lib/portfolio-telemetry-body";
import { saveEvent } from "@/lib/portfolio-telemetry-store";

export const runtime = "nodejs";

const MAX_BYTES = 1024;
const WINDOW_MS = 60_000;
const allowEvent = createRateLimit(90, 2_400, WINDOW_MS);

function reply(status: number) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (status === 429) headers.set("Retry-After", String(Math.ceil((WINDOW_MS - Date.now() % WINDOW_MS) / 1000)));
  return new Response(null, { status, headers });
}

export async function POST(request: Request) {
  const ip = request.headers.get(CLIENT_IP_HEADER);
  if (process.env.PORTFOLIO_SERVER_ACTIVE !== "1" || !ip || !isIP(ip)) return reply(503);
  const origin = request.headers.get(SITE_ORIGIN_HEADER);
  if (!origin || request.headers.get("origin") !== origin) return reply(403);
  if (!/^application\/json\s*(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  if (!allowEvent(ip)) return reply(429);
  const body = await boundedText(request, MAX_BYTES);
  if ("status" in body) return reply(body.status);
  let value: unknown;
  try { value = JSON.parse(body.text); }
  catch { return reply(400); }

  const event = parseEvent(value);
  if (!event) return reply(400);
  const visitorUuid = visitorFromRequest(request.headers);
  if (!visitorUuid || analyticsBlocked(request.headers)) return reply(204);
  saveEvent({
    ...event,
    visitorUuid,
    ip,
    occurredAt: Date.now(),
    userAgent: telemetryUserAgent(request.headers.get("user-agent")),
  });
  return reply(204);
}
