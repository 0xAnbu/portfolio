import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { parseEvent } from "@/lib/portfolio-telemetry-events";
import { analyticsBlocked, CLIENT_IP_HEADER, createRateLimit, visitorCookie, visitorFromCookie } from "@/lib/portfolio-telemetry-ingress.mjs";
import { boundedText } from "@/lib/portfolio-telemetry-body";
import { saveEvent } from "@/lib/portfolio-telemetry-store";

export const runtime = "nodejs";

const MAX_BYTES = 1024;
const WINDOW_MS = 60_000;
const allowEvent = createRateLimit(90, 2_400, WINDOW_MS);

function reply(status: number, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  if (status === 429) headers.set("Retry-After", String(Math.ceil((WINDOW_MS - Date.now() % WINDOW_MS) / 1000)));
  return new Response(null, { status, headers });
}

export async function POST(request: Request) {
  const ip = request.headers.get(CLIENT_IP_HEADER);
  if (process.env.PORTFOLIO_SERVER_ACTIVE !== "1" || !ip || !isIP(ip)) return reply(503);
  const origin = process.env.PORTFOLIO_ORIGIN;
  if (!origin || request.headers.get("origin") !== origin) return reply(403);
  if (!/^application\/json\s*(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  if (!allowEvent(ip)) return reply(429);
  const body = await boundedText(request, MAX_BYTES);
  if ("status" in body) return reply(body.status);
  let value: unknown;
  try { value = JSON.parse(body.text); }
  catch { return reply(400); }

  const visitorUuid = visitorFromCookie(request.headers.get("cookie"));
  if (value && typeof value === "object" && "choice" in value && Object.keys(value).length === 1) {
    if (value.choice === "off") return reply(204, visitorCookie(null));
    if (value.choice !== "on") return reply(400);
    if (analyticsBlocked(request.headers)) return reply(403);
    return reply(204, visitorUuid ? undefined : visitorCookie(randomUUID()));
  }

  const event = parseEvent(value, origin, request.headers.get("referer"));
  if (!event) return reply(400);
  if (!visitorUuid || analyticsBlocked(request.headers)) return reply(204);
  const userAgent = request.headers.get("user-agent");
  saveEvent({
    ...event,
    visitorUuid,
    ip,
    occurredAt: Date.now(),
    userAgent: userAgent?.slice(0, 384).replaceAll(/[\p{Cc}]/gu, "").trim() || null,
  });
  return reply(204);
}
