import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import next from "next";
import {
  CLIENT_IP_HEADER,
  DASHBOARD_CSRF_HEADER,
  DASHBOARD_HEADER,
  DASHBOARD_HEADERS,
  SITE_ORIGIN_HEADER,
  SECURE_COOKIES_HEADER,
  analyticsBlocked,
  createDashboardAccess,
  createRateLimit,
  normalizeIp,
  portfolioOrigin,
  telemetryUserAgent,
  trustedProxyIp,
  visitorCookie,
  visitorFromRequest,
} from "./src/lib/portfolio-telemetry-ingress.mjs";
import { openTelemetry } from "./src/lib/portfolio-telemetry-init.mjs";
import { externalReferrer } from "./src/lib/portfolio-telemetry-events.ts";
import { maintainTelemetry, saveEvent } from "./src/lib/portfolio-telemetry-store.ts";

const dev = process.argv.includes("--dev");
const portText = process.env.PORT || "3000";
const port = Number(portText);
if (!/^\d+$/.test(portText) || port < 1 || port > 65535) throw new Error("PORT no es válido.");
const hostname = process.env.PORTFOLIO_HOST || "0.0.0.0";
const dir = fileURLToPath(new URL(".", import.meta.url));

const server = createServer();
const app = next({ dev, dir, hostname, port, httpServer: server });
await app.prepare();
const handle = app.getRequestHandler();
const proxyIp = trustedProxyIp(process.env.TRUSTED_PROXY_IP);
const dashboard = createDashboardAccess(process.env.INTERACTIONS_DASHBOARD_KEY);
process.env.PORTFOLIO_SERVER_ACTIVE = "1";
process.env.PORTFOLIO_ORIGIN = portfolioOrigin(process.env.PORTFOLIO_ORIGIN, String(port));
const maintenance = maintainTelemetry(openTelemetry(dir));
server.on("close", () => clearInterval(maintenance));

const possibleDashboardPath = /interactions|[%\\]/i;

function dashboardUrl(target) {
  if (!target?.startsWith("/")) return undefined;
  const query = target.indexOf("?");
  if (!possibleDashboardPath.test(query < 0 ? target : target.slice(0, query))) return undefined;
  const url = new URL(`http://portfolio.invalid${target}`);
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    path = url.pathname;
  }
  path = path.replace(/[\\/]+/g, "/").toLowerCase();
  if (path === "/interactions" || path.startsWith("/interactions/")) {
    return { url, exact: path === "/interactions" || path === "/interactions/" };
  }
}

function protectDashboardResponse(res) {
  // Next's general headers also apply to this route. Keep the private policy
  // authoritative when the response is sent, including for framework errors.
  const writeHead = res.writeHead;
  res.writeHead = function (status, ...args) {
    for (const [name, value] of Object.entries(DASHBOARD_HEADERS)) this.setHeader(name, value);
    return writeHead.call(this, status, ...args);
  };
}

function notFound(res) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("No encontrado");
}

const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

function siteUrl(host, forwardedProtocol) {
  if (!host || !/^(?:\[[\da-f:.]+\]|[a-z\d.-]+)(?::\d+)?$/i.test(host)) return;
  return URL.parse(`${forwardedProtocol === "https" ? "https" : "http"}://${host}`);
}

const allowVisit = createRateLimit(90, 2_400, 60_000);

function trackPageLoad(req, res, origin, ip) {
  const headers = { get(name) {
    const value = req.headers[name];
    return typeof value === "string" ? value : null;
  } };
  if (analyticsBlocked(headers) || !allowVisit(ip)) return;
  const currentVisitor = visitorFromRequest(headers);
  const visitorUuid = currentVisitor ?? randomUUID();
  if (!currentVisitor) res.setHeader("Set-Cookie", visitorCookie(headers, visitorUuid));

  const occurredAt = Date.now();
  res.once("finish", () => {
    if (res.statusCode !== 200) return;
    try {
      saveEvent({
        eventId: randomUUID(), visitorUuid, occurredAt, ip, type: "visit", path: "/", section: null, target: null,
        userAgent: telemetryUserAgent(headers.get("user-agent")), referer: externalReferrer(headers.get("referer"), origin),
      });
    } catch (error) {
      console.error("No se pudo registrar la carga del portfolio:", error);
    }
  });
}

server.on("request", (req, res) => {
  const peer = normalizeIp(req.socket.remoteAddress);
  const realIp = req.headers["x-real-ip"];
  const behindProxy = Boolean(peer && peer === proxyIp);
  const ip = behindProxy && typeof realIp === "string" ? normalizeIp(realIp) ?? peer : peer;
  delete req.headers[CLIENT_IP_HEADER];
  if (ip) req.headers[CLIENT_IP_HEADER] = ip;
  // Neither the browser's Origin nor client-supplied forwarding headers
  // define the destination we trust. The TLS proxy preserves Host.
  delete req.headers[SITE_ORIGIN_HEADER];
  delete req.headers[SECURE_COOKIES_HEADER];
  const site = siteUrl(req.headers.host, behindProxy ? req.headers["x-forwarded-proto"] : undefined);
  const useSecureCookies = site && (site.protocol === "https:" ||
    (loopbackHosts.has(site.hostname) && (ip === "127.0.0.1" || ip === "::1")));
  if (site) req.headers[SITE_ORIGIN_HEADER] = site.origin;
  if (useSecureCookies) {
    req.headers[SECURE_COOKIES_HEADER] = "1";
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  }
  delete req.headers[DASHBOARD_HEADER];
  delete req.headers[DASHBOARD_CSRF_HEADER];
  const csrf = useSecureCookies ? dashboard.csrf(req.headers.cookie) : undefined;
  if (csrf) req.headers[DASHBOARD_HEADER] = "1";

  const privateRoute = dashboardUrl(req.url);
  if (privateRoute) {
    protectDashboardResponse(res);
    if (!useSecureCookies || !privateRoute.exact || !["GET", "HEAD", "POST"].includes(req.method)) return notFound(res);
    const { url } = privateRoute;
    const keys = url.searchParams.getAll("q");
    if (keys.length) {
      if (req.method === "POST") return notFound(res);
      const cookie = ip && dashboard.start(ip, keys);
      if (!cookie) return notFound(res);
      res.statusCode = 303;
      res.setHeader("Location", "/interactions");
      res.setHeader("Set-Cookie", cookie);
      return res.end();
    }
    if (!csrf) return notFound(res);
    req.headers[DASHBOARD_CSRF_HEADER] = csrf;
    req.url = `/interactions${url.search}`;
  }

  if (site && ip && req.method === "GET" && (req.url === "/" || req.url?.startsWith("/?")) &&
      req.headers.accept?.includes("text/html") &&
      (!req.headers["sec-fetch-dest"] || req.headers["sec-fetch-dest"] === "document") &&
      !req.headers["sec-purpose"] && req.headers.purpose !== "prefetch") {
    trackPageLoad(req, res, site.origin, ip);
  }

  handle(req, res).catch(() => {
    if (res.headersSent) {
      res.destroy();
    } else {
      res.statusCode = 500;
      res.end("No se pudo procesar la solicitud");
    }
  });
});

server.listen(port, hostname, () => {
  console.log(`Portfolio en ${hostname}:${port}${dev ? " (desarrollo)" : ""}`);
});
