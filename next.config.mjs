import { networkInterfaces } from "node:os";
import constants from "next/constants.js";
import { DASHBOARD_HEADERS } from "./src/lib/portfolio-telemetry-ingress.mjs";

const publicPolicy = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "worker-src 'self' blob:", "object-src 'none'",
  "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: publicPolicy }] : []),
        ],
      },
      {
        source: "/interactions/:path*",
        headers: Object.entries(DASHBOARD_HEADERS).map(([key, value]) => ({ key, value })),
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default function config(phase) {
  if (phase !== constants.PHASE_DEVELOPMENT_SERVER) return nextConfig;

  const allowedDevOrigins = new Set(["127.0.0.1"]);
  for (const entries of Object.values(networkInterfaces())) {
    for (const { address, family, internal } of entries ?? []) {
      if (!internal) allowedDevOrigins.add(family === "IPv6" ? `[${address}]` : address);
    }
  }
  const origin = URL.parse(process.env.PORTFOLIO_ORIGIN || "");
  if (origin && ["http:", "https:"].includes(origin.protocol)) allowedDevOrigins.add(origin.hostname);

  return { ...nextConfig, allowedDevOrigins: [...allowedDevOrigins] };
}
