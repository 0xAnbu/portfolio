import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import next from "next";
import {
  CLIENT_IP_HEADER,
  DASHBOARD_CSRF_HEADER,
  DASHBOARD_HEADER,
  DASHBOARD_HEADERS,
  createDashboardAccess,
  normalizeIp,
  portfolioOrigin,
  trustedProxyIp,
} from "./src/lib/portfolio-telemetry-ingress.mjs";
import { openTelemetry } from "./src/lib/portfolio-telemetry-init.mjs";
import { maintainTelemetry } from "./src/lib/portfolio-telemetry-store.ts";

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

server.on("request", (req, res) => {
  const peer = normalizeIp(req.socket.remoteAddress);
  const realIp = req.headers["x-real-ip"];
  const ip = peer && peer === proxyIp && typeof realIp === "string" ? normalizeIp(realIp) ?? peer : peer;
  delete req.headers[CLIENT_IP_HEADER];
  if (ip) req.headers[CLIENT_IP_HEADER] = ip;
  delete req.headers[DASHBOARD_HEADER];
  delete req.headers[DASHBOARD_CSRF_HEADER];
  const csrf = dashboard.csrf(req.headers.cookie);
  if (csrf) req.headers[DASHBOARD_HEADER] = "1";

  const privateRoute = dashboardUrl(req.url);
  if (privateRoute) {
    protectDashboardResponse(res);
    if (!privateRoute.exact || !["GET", "HEAD", "POST"].includes(req.method)) return notFound(res);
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
