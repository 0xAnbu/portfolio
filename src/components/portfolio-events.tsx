"use client";

import type { Section } from "@/data/portfolio";

import type { ClientEventType } from "@/lib/portfolio-telemetry-events";

function eventId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // getRandomValues is also available on plain HTTP, unlike randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function record(type: ClientEventType, section?: Section, target?: string) {
  if (document.documentElement.dataset.analytics !== "on" || !globalThis.crypto) return;
  void fetch("/api/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventId: eventId(), type, section, target }),
    keepalive: true,
  }).catch(() => { /* An unavailable analytics endpoint must not prevent navigation. */ });
}
