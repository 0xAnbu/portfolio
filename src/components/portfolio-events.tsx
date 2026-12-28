"use client";

import { useEffect } from "react";
import type { Section } from "@/data/portfolio";

import type { ClientEventType } from "@/lib/portfolio-telemetry-events";
type PublicPath = "/" | "/privacidad";

export function record(type: ClientEventType, section?: Section, target?: string, path: PublicPath = "/", referrer?: string) {
  if (document.documentElement.dataset.analytics !== "on" || !globalThis.crypto?.randomUUID) return;
  void fetch("/api/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventId: crypto.randomUUID(), type, section, target, path, referrer }),
    keepalive: true,
  }).catch(() => { /* An unavailable analytics endpoint must not prevent navigation. */ });
}

export default function PageVisit({ path = "/" }: { path?: PublicPath }) {
  useEffect(() => {
    const source = URL.parse(document.referrer);
    const referrer = source && source.origin !== location.origin && ["https:", "http:"].includes(source.protocol) ? source.origin : undefined;
    record("visit", undefined, undefined, path, referrer);
  }, [path]);
  return null;
}
