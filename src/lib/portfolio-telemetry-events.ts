import { isUuid } from "./portfolio-telemetry-ingress.mjs";

export const EVENT_TYPES = [
  "visit", "pageview", "section", "navigation", "topology", "theme", "action", "external", "project", "contact",
] as const;

export const SECTIONS = ["inicio", "perfil", "habilidades", "experiencia", "proyectos", "contacto"] as const;

export type EventType = (typeof EVENT_TYPES)[number];
export type ClientEventType = Exclude<EventType, "pageview">;
export type Section = (typeof SECTIONS)[number];

const projects = ["ai-gate", "agentoffice", "inspector-g"];
const targets: Partial<Record<EventType, readonly string[]>> = {
  topology: ["mapa", "nodo", "arrastre", "restaurar"],
  theme: ["claro", "oscuro"],
  action: [...SECTIONS, "auditoria", "infraestructura", "automatizacion", "ia"],
  external: ["linkedin", "github", "hackerone", "hackthebox", "tryhackme", "credenciales", ...projects],
  project: projects,
  contact: ["linkedin", "github", "formulario", "enviado"],
};

const fields = ["eventId", "type", "section", "target", "path", "referrer"];

export function isEventType(value: unknown): value is EventType {
  return (EVENT_TYPES as readonly unknown[]).includes(value);
}

export function isSection(value: unknown): value is Section {
  return (SECTIONS as readonly unknown[]).includes(value);
}

export function externalReferrer(value: string | null, origin: string): string | null {
  if (!value || value.length > 512) return null;
  try {
    const url = new URL(value);
    if ((url.protocol === "http:" || url.protocol === "https:") &&
        !url.username && !url.password && url.origin !== origin && url.origin.length <= 255) {
      return url.origin;
    }
  } catch {
    // Invalid referrers are not useful and are never stored as raw text.
  }
  return null;
}

export function parseEvent(value: unknown, origin: string, referer: string | null) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => !fields.includes(key))) return null;
  const { eventId, type, section, target, path = "/", referrer } = value as Record<string, unknown>;
  if (!isUuid(eventId) || !isEventType(type) || type === "pageview" ||
      (section !== undefined && !isSection(section)) || (path !== "/" && path !== "/privacidad")) return null;
  if (Boolean(targets[type]) !== (target !== undefined) ||
      (target !== undefined && (typeof target !== "string" || !targets[type]?.includes(target)))) return null;
  if ((type === "section" || type === "navigation" || type === "topology") && !section) return null;
  if (referrer !== undefined && (type !== "visit" || typeof referrer !== "string" || referrer.length > 512)) return null;

  return {
    eventId,
    type,
    section: section ?? null,
    target: target ?? null,
    path,
    referer: type === "visit" ? externalReferrer(referrer ?? referer, origin) : null,
  };
}
