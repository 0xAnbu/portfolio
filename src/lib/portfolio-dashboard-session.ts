import { createHash, createHmac, randomBytes } from "node:crypto";
import { createSession, hasSession, revokeSession } from "./portfolio-telemetry-db";
import { safeEqual, sessionToken } from "./portfolio-telemetry-ingress.mjs";

function dashboardKey() {
  const key = process.env.INTERACTIONS_DASHBOARD_KEY;
  return key && key.length >= 32 && key.length <= 512 ? key : undefined;
}

export function dashboardEnabled() {
  return Boolean(dashboardKey());
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const tokenHash = (key: string, token: string) => createHmac("sha256", key).update(token).digest("hex");

export async function beginDashboardSession(proof: string) {
  const key = dashboardKey();
  if (!key || !proof || proof.length > 512 || !safeEqual(digest(proof), digest(key))) return null;
  const token = randomBytes(32).toString("hex");
  await createSession(tokenHash(key, token));
  return token;
}

export async function dashboardSession(headers: Headers) {
  const token = sessionToken(headers);
  const key = dashboardKey();
  if (!key || !token) return null;
  const hash = tokenHash(key, token);
  if (!await hasSession(hash)) return null;
  return { csrf: digest(`dashboard-csrf:${token}`), revoke: () => revokeSession(hash) };
}
