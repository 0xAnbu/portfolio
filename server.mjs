import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import next from "next";
import {
  CLIENT_IP_HEADER, SITE_ORIGIN_HEADER, SECURE_COOKIES_HEADER,
  normalizeIp, portfolioOrigin, secureContext, siteUrl, trustedProxyIp,
} from "./src/lib/portfolio-telemetry-ingress.mjs";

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
process.env.PORTFOLIO_SERVER_ACTIVE = "1";
process.env.PORTFOLIO_ORIGIN = portfolioOrigin(process.env.PORTFOLIO_ORIGIN, String(port));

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
  const useSecureCookies = secureContext(site, ip);
  if (site) req.headers[SITE_ORIGIN_HEADER] = site.origin;
  if (useSecureCookies) {
    req.headers[SECURE_COOKIES_HEADER] = "1";
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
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
