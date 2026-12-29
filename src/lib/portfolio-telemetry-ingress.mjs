import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const CLIENT_IP_HEADER = "x-portfolio-client-ip";
export const SITE_ORIGIN_HEADER = "x-portfolio-site-origin";
export const SECURE_COOKIES_HEADER = "x-portfolio-secure-cookies";
export const DASHBOARD_HEADER = "x-portfolio-dashboard";
export const DASHBOARD_CSRF_HEADER = "x-portfolio-dashboard-csrf";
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
const SESSION_SECONDS = 30 * 60;

/** @param {unknown} value @returns {value is string} */
export function isUuid(value) {
  return typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value);
}

/** @param {{get(name: string): string | null}} headers */
export function visitorFromRequest(headers) {
  if (!headers.get(SITE_ORIGIN_HEADER)) return null;
  const pattern = headers.get(SECURE_COOKIES_HEADER) === "1"
    ? /(?:^|;\s*)__Host-portfolio-visitor=([^;]*)(?:;|$)/
    : /(?:^|;\s*)portfolio-visitor=([^;]*)(?:;|$)/;
  const value = pattern.exec(headers.get("cookie") ?? "")?.[1];
  return isUuid(value) ? value : null;
}

/** @param {{get(name: string): string | null}} headers @param {string} visitor */
export function visitorCookie(headers, visitor) {
  const secure = headers.get(SECURE_COOKIES_HEADER) === "1";
  const name = secure ? SECURE_VISITOR_COOKIE : HTTP_VISITOR_COOKIE;
  return `${name}=${visitor}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax; Max-Age=${VISITOR_SECONDS}`;
}

/** @param {string | null} value */
export function telemetryUserAgent(value) {
  return value?.slice(0, 384).replaceAll(/[\p{Cc}]/gu, "").trim() || null;
}

/** @param {{get(name: string): string | null}} headers */
export function analyticsBlocked(headers) {
  return headers.get(DASHBOARD_HEADER) === "1" || headers.get("sec-gpc") === "1" || headers.get("dnt") === "1";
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

/** @param {number} perIp @param {number} total @param {number} windowMs */
export function createRateLimit(perIp, total, windowMs) {
  const counts = new Map();
  let window = 0;
  let used = 0;

  /** @param {string} ip */
  return (ip) => {
    const current = Math.floor(Date.now() / windowMs);
    if (window !== current) {
      counts.clear();
      window = current;
      used = 0;
    }
    if (used >= total) return false;
    const count = counts.get(ip) ?? 0;
    if (count >= perIp) return false;
    counts.set(ip, count + 1);
    used += 1;
    return true;
  };
}

/** @param {string} value */
const digest = (value) => createHash("sha256").update(value).digest();

/** @param {string | undefined} key */
export function createDashboardAccess(key) {
  if (key && key.length > 512) throw new Error("INTERACTIONS_DASHBOARD_KEY supera el límite de longitud.");
  const expected = key ? digest(key) : undefined;
  const signingKey = expected ? randomBytes(32) : undefined;
  const allowAttempt = createRateLimit(8, 120, 5 * 60_000);

  /** @param {string} expiry */
  const sign = (expiry) => createHmac("sha256", signingKey).update(expiry).digest();

  return {
    /** @param {string} ip @param {string[]} keys */
    start(ip, keys) {
      if (!expected || !allowAttempt(ip) || keys.length !== 1 || keys[0].length > 512 ||
          !timingSafeEqual(digest(keys[0]), expected)) return undefined;
      const expiry = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
      const payload = `${expiry}.${randomBytes(16).toString("hex")}`;
      const value = `${payload}.${sign(payload).toString("hex")}`;
      return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
    },
    /** @param {string | undefined} header */
    csrf(header) {
      if (!expected || !header) return;
      const match = /(?:^|;\s*)__Host-portfolio-interactions=((\d{10})\.[0-9a-f]{32})\.([0-9a-f]{64})(?:;|$)/.exec(header);
      if (!match || Number(match[2]) <= Math.floor(Date.now() / 1000) ||
          !timingSafeEqual(sign(match[1]), Buffer.from(match[3], "hex"))) return;
      return sign(`csrf:${match[1]}`).toString("hex");
    },
  };
}
