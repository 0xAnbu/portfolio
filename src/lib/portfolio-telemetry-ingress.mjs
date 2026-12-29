import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const CLIENT_IP_HEADER = "x-portfolio-client-ip";
export const SITE_ORIGIN_HEADER = "x-portfolio-site-origin";
export const SECURE_COOKIES_HEADER = "x-portfolio-secure-cookies";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const DASHBOARD_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
};

const SESSION_COOKIE = "__Host-portfolio-interactions";
const SECURE_VISITOR_COOKIE = "__Host-portfolio-visitor";
const HTTP_VISITOR_COOKIE = "portfolio-visitor";
const VISITOR_SECONDS = 90 * 86_400;
export const SESSION_SECONDS = 30 * 60;

/** @param {unknown} value @returns {value is string} */
export function isUuid(value) {
  return typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value);
}

/** @param {Headers} headers @param {boolean} secure */
export function visitorFromRequest(headers, secure) {
  const pattern = secure
    ? /(?:^|;\s*)__Host-portfolio-visitor=([^;]*)(?:;|$)/
    : /(?:^|;\s*)portfolio-visitor=([^;]*)(?:;|$)/;
  const value = pattern.exec(headers.get("cookie") ?? "")?.[1];
  return isUuid(value) ? value : null;
}

/** @param {string} visitor @param {boolean} secure */
export function visitorCookie(visitor, secure) {
  const name = secure ? SECURE_VISITOR_COOKIE : HTTP_VISITOR_COOKIE;
  return `${name}=${visitor}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax; Max-Age=${VISITOR_SECONDS}`;
}

/** @param {string | null} value */
export function telemetryUserAgent(value) {
  return value?.slice(0, 384).replaceAll(/[\p{Cc}]/gu, "").trim() || null;
}

/** @param {Headers} headers */
export function privacyRequested(headers) {
  return headers.get("sec-gpc") === "1" || headers.get("dnt") === "1";
}

/** @param {string | undefined} value */
export function normalizeIp(value) {
  const ip = value?.trim();
  if (!ip || ip.includes("%")) return undefined;
  const family = isIP(ip);
  if (family === 4) return ip;
  if (family !== 6) return undefined;

  const normalized = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(normalized);
  if (!mapped) return normalized;
  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

/** @param {string | null | undefined} host @param {string | null | undefined} protocol */
export function siteUrl(host, protocol) {
  if (!host || !/^(?:\[[\da-f:.]+\]|[a-z\d.-]+)(?::\d+)?$/i.test(host)) return null;
  return URL.parse(`${protocol === "https" ? "https" : "http"}://${host}`);
}

/** @param {URL | null} site @param {string | undefined} ip */
export function secureContext(site, ip) {
  return Boolean(site && (site.protocol === "https:" ||
    (LOOPBACK.has(site.hostname) && (ip === "127.0.0.1" || ip === "::1"))));
}

/** @param {Headers} headers */
export function requestContext(headers) {
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "development") {
    // The Vercel edge sets this dedicated header independently of x-forwarded-for.
    const ip = normalizeIp(headers.get("x-vercel-forwarded-for") ?? undefined);
    const site = siteUrl(headers.get("host"), "https");
    return ip && site ? { ip, origin: site.origin, secure: true } : null;
  }
  if (process.env.PORTFOLIO_SERVER_ACTIVE !== "1") return null;
  const ip = normalizeIp(headers.get(CLIENT_IP_HEADER) ?? undefined);
  const origin = headers.get(SITE_ORIGIN_HEADER);
  return ip && origin ? { ip, origin, secure: headers.get(SECURE_COOKIES_HEADER) === "1" } : null;
}

/** @param {Headers} headers @param {string} origin @param {boolean} [privateForm] */
export function sameOrigin(headers, origin, privateForm = false) {
  const source = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  return site !== "cross-site" && (source === origin ||
    // no-referrer may produce an opaque Origin for same-origin HTML forms.
    (privateForm && (source === null || source === "null") && site === "same-origin"));
}

/** @param {string | undefined} value */
export function trustedProxyIp(value) {
  if (!value) return undefined;
  const ip = normalizeIp(value);
  if (!ip) throw new Error("TRUSTED_PROXY_IP debe contener una única dirección IPv4 o IPv6 válida.");
  return ip;
}

/** @param {string | undefined} value @param {string} defaultPort */
export function portfolioOrigin(value, defaultPort) {
  try {
    const url = new URL(value || `http://localhost:${defaultPort}`);
    if ((url.protocol === "http:" || url.protocol === "https:") && url.href === `${url.origin}/`) {
      return url.origin;
    }
  } catch {
    // Do not echo deployment configuration in the error.
  }
  throw new Error("PORTFOLIO_ORIGIN debe ser un origen HTTP(S), sin ruta, credenciales ni consulta.");
}

/** @param {Headers} headers */
export function sessionToken(headers) {
  return /(?:^|;\s*)__Host-portfolio-interactions=([0-9a-f]{64})(?:;|$)/.exec(headers.get("cookie") ?? "")?.[1];
}

/** @param {string} token */
export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${token ? SESSION_SECONDS : 0}`;
}

/** @param {string} a @param {string} b */
export function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
