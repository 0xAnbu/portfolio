"use client";

import type { Section } from "@/data/portfolio";

import type { ClientEventType } from "@/lib/portfolio-telemetry-events";

const CAPACITY = 16;
const MAX_AGE = 30_000;
const TIMEOUT = 2_000;
const MAX_ATTEMPTS = 3;

type QueuedEvent = { body: string; expiresAt: number; attempts: number };
const queue: QueuedEvent[] = [];
let ready = false;
let scheduled = false;
let disabled = false;
let suspended = false;
let sending = false;
let nextAttemptAt = 0;
let timer = 0;

function canTrack() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return !disabled && location.pathname === "/" && Boolean(globalThis.crypto) &&
    nav.globalPrivacyControl !== true && nav.doNotTrack !== "1" &&
    (window as Window & { doNotTrack?: string }).doNotTrack !== "1";
}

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

function event(type: ClientEventType | "visit", fields: { section?: Section; target?: string; referer?: string }): QueuedEvent {
  return { body: JSON.stringify({ eventId: eventId(), type, ...fields }), expiresAt: Date.now() + MAX_AGE, attempts: 0 };
}

function retryAfter(response: Response, now: number) {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value) return 0;
  const at = /^\d+$/.test(value) ? now + Number(value) * 1_000 : Date.parse(value);
  return at > now ? at : 0;
}

async function send(entry: QueuedEvent, now: number) {
  sending = true;
  entry.attempts++;
  let retry = false;
  try {
    const response = await fetch("/api/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: entry.body,
      keepalive: true,
      redirect: "error",
      referrerPolicy: "origin",
      signal: AbortSignal.timeout(Math.min(TIMEOUT, entry.expiresAt - now)),
    });
    disabled = [404, 405, 410, 501].includes(response.status);
    retry = !disabled && (response.status === 408 || response.status === 429 || response.status >= 500);
    if (retry) nextAttemptAt = retryAfter(response, Date.now());
  } catch {
    retry = true;
  }
  if (retry) {
    // Apply the cooldown to the whole queue, including after the last attempt.
    const delay = 250 * 2 ** (entry.attempts - 1) * (1 + Math.random() / 2);
    nextAttemptAt = Math.max(nextAttemptAt, Date.now() + delay);
  }
  if (!retry || entry.attempts >= MAX_ATTEMPTS) queue.shift();
  sending = false;
  drain();
}

function drain(lastChance = false) {
  window.clearTimeout(timer);
  timer = 0;
  if (!ready || sending) return;
  if (!canTrack()) {
    queue.length = 0;
    return;
  }
  const now = Date.now();
  while (queue[0] && queue[0].expiresAt <= now) queue.shift();
  const entry = queue[0];
  if (!entry) return;
  const canSend = navigator.onLine && (lastChance || (!suspended && !document.hidden));
  if (canSend && nextAttemptAt <= now) {
    void send(entry, now);
  } else if (!suspended) {
    const wakeAt = Math.min(entry.expiresAt, canSend ? nextAttemptAt : Infinity);
    timer = window.setTimeout(drain, wakeAt - now);
  }
}

function wake() {
  if (!timer) timer = window.setTimeout(drain, 0);
}

function referrerOrigin() {
  if (!document.referrer) return undefined;
  try {
    const url = new URL(document.referrer);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password &&
        url.origin !== location.origin && url.origin.length <= 255) return url.origin;
  } catch {
    // Never send an unparseable referrer.
  }
}

export function scheduleVisit() {
  if (scheduled || !canTrack()) return;
  scheduled = true;
  window.addEventListener("online", () => drain());
  document.addEventListener("visibilitychange", () => drain());
  window.addEventListener("pagehide", () => {
    suspended = true;
    // Keep at most one request in flight even when leaving the document.
    drain(true);
  });
  window.addEventListener("pageshow", () => {
    suspended = false;
    drain();
  });
  // The effect runs after hydration; the nested frame gives the browser a paint
  // opportunity before the first send. Page lifetime also covers BFCache restores.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (canTrack()) queue.unshift(event("visit", { referer: referrerOrigin() }));
    ready = true;
    wake();
  }));
}

export function record(type: ClientEventType, section?: Section, target?: string) {
  // Reserve a slot for the visit while the first paint is still pending.
  if (!canTrack() || queue.length >= CAPACITY - Number(!ready)) return;
  queue.push(event(type, { section, target }));
  if (ready) wake();
}
