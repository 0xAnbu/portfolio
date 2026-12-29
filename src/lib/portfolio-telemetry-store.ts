import type { ClientEventType, EventType, Section } from "./portfolio-telemetry-events";

type SqlValue = string | number | null;
type Statement = {
  run(...values: SqlValue[]): { changes: number | bigint };
  get(...values: SqlValue[]): unknown;
  all(...values: SqlValue[]): unknown[];
};
type Database = { exec(sql: string): void; prepare(sql: string): Statement };

type EventFields = {
  ip: string; occurredAt: number; path: string; section: Section | null;
  target: string | null; userAgent: string | null; referer: string | null;
};
export type StoredEvent = EventFields & { type: EventType; eventRef: string; visitorUuid: string | null };
type IncomingEvent = EventFields & { type: ClientEventType | "visit"; eventId: string; visitorUuid: string };
type Store = { db: Database; insert: Statement; lastSeen: Statement; receipt: Statement; retentionDays: number };

export const SORTS = ["ultima", "primera", "visitas", "acciones"] as const;
export type VisitorSort = (typeof SORTS)[number];
export type Filters = {
  from: number; until: number; type: EventType | null; section: Section | null;
  visitor: string | null; sort: VisitorSort; visitorsPage: number; eventsPage: number;
};
export type Removal = { kind: "events"; refs: readonly string[] } | { kind: "visitor"; uuid: string } | { kind: "identified" | "all" };

type Counts = { visits: number; ips: number; events: number };
export type DailyCounts = { date: string; visits: number; events: number };
type SectionCount = { section: Section; occurrences: number };
type InteractionCount = { type: EventType; target: string | null; occurrences: number };
type RefererCount = { referer: string | null; occurrences: number };
export type VisitorRow = {
  uuid: string; firstVisit: number | null; lastVisit: number | null; lastSeen: number;
  ip: string; userAgent: string | null; visits: number; actions: number; topology: number;
  byType: Partial<Record<EventType, number>>; bySection: Partial<Record<Section, number>>;
};

const STORE: unique symbol = Symbol.for("portfolio.telemetry.sqlite");
const instance = globalThis as typeof globalThis & { [STORE]?: Store };
export const DAY_MS = 86_400_000;
const VISIT_IDLE_MS = 30 * 60_000;
export const VISITORS_PER_PAGE = 30;
export const EVENTS_PER_PAGE = 100;
const DELIBERATE = "type NOT IN ('visit', 'pageview', 'section')";
const visitorOrder: Record<VisitorSort, string> = {
  ultima: "lastVisit DESC, lastSeen DESC", primera: "firstVisit ASC NULLS LAST",
  visitas: "visits DESC, lastSeen DESC", acciones: "actions DESC, lastSeen DESC",
};

function store() {
  const active = instance[STORE];
  if (!active) throw new Error("La base de interacciones todavía no está abierta.");
  return active;
}

export function maintainTelemetry({ db, retentionDays }: { db: Database; retentionDays: number }) {
  instance[STORE] = {
    db,
    retentionDays,
    insert: db.prepare(`INSERT INTO interactions
      (ip, occurred_at, type, path, section, target, user_agent, referer, visitor_uuid, event_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    lastSeen: db.prepare("SELECT occurred_at FROM interactions WHERE visitor_uuid = ? ORDER BY occurred_at DESC, id DESC LIMIT 1"),
    receipt: db.prepare(`INSERT OR IGNORE INTO interaction_receipts (event_uuid, accepted_at)
      SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM interactions WHERE event_ref = ?)`),
  };
  const prune = db.prepare("DELETE FROM interactions WHERE occurred_at < ?");
  const pruneReceipts = db.prepare("DELETE FROM interaction_receipts WHERE accepted_at < ?");
  const purge = () => {
    const now = Date.now();
    const { changes } = prune.run(now - retentionDays * DAY_MS);
    pruneReceipts.run(now - DAY_MS);
    if (changes) db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  };
  purge();
  return setInterval(() => {
    try { purge(); }
    catch (error) { console.error("No se pudo aplicar la retención de interacciones:", error); }
  }, 60 * 60_000).unref();
}

export function getRetentionDays() {
  return store().retentionDays;
}

export function saveEvent(event: IncomingEvent) {
  const { db, insert, lastSeen, receipt } = store();
  const { eventId, visitorUuid, occurredAt, ip, path, userAgent, referer, section, target, type } = event;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (receipt.run(eventId, occurredAt, eventId).changes) {
      const previous = lastSeen.get(visitorUuid) as { occurred_at: number } | undefined;
      const startsVisit = !previous || occurredAt - previous.occurred_at >= VISIT_IDLE_MS;
      if (startsVisit && type !== "visit") {
        insert.run(ip, occurredAt, "visit", path, null, null, userAgent, null, visitorUuid, `visit-${eventId}`);
      }
      insert.run(ip, occurredAt, type === "visit" && !startsVisit ? "pageview" : type, path,
        section, target, userAgent, referer, visitorUuid, eventId);
    }
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

function visitorRows(db: Database, filters: Filters, cutoff: number, where: string, params: SqlValue[]) {
  const visitors = db.prepare(`WITH matching AS (
    SELECT DISTINCT visitor_uuid FROM interactions WHERE visitor_uuid IS NOT NULL AND ${where}
  ), summary AS (
    SELECT visitor_uuid AS uuid, MIN(CASE WHEN type = 'visit' THEN occurred_at END) AS firstVisit,
      MAX(CASE WHEN type = 'visit' THEN occurred_at END) AS lastVisit,
      MAX(occurred_at) AS lastSeen, COUNT(CASE WHEN type = 'visit' THEN 1 END) AS visits,
      COUNT(CASE WHEN ${DELIBERATE} THEN 1 END) AS actions, COUNT(CASE WHEN type = 'topology' THEN 1 END) AS topology
    FROM interactions WHERE visitor_uuid IN (SELECT visitor_uuid FROM matching) AND occurred_at >= ?
    GROUP BY visitor_uuid
  ) SELECT summary.*, last.ip, last.user_agent AS userAgent FROM summary JOIN interactions last ON last.id = (
    SELECT id FROM interactions WHERE visitor_uuid = summary.uuid ORDER BY occurred_at DESC, id DESC LIMIT 1
  ) ORDER BY ${visitorOrder[filters.sort]}, uuid LIMIT ? OFFSET ?`).all(
    ...params, cutoff, VISITORS_PER_PAGE + 1, (filters.visitorsPage - 1) * VISITORS_PER_PAGE,
  ) as VisitorRow[];
  const hasMoreVisitors = visitors.length > VISITORS_PER_PAGE;
  if (hasMoreVisitors) visitors.pop();
  if (visitors.length) {
    const byId = new Map(visitors.map(row => {
      row.byType = {}; row.bySection = {};
      return [row.uuid, row];
    }));
    const groups = db.prepare(`SELECT visitor_uuid AS uuid, type, CASE WHEN type = 'section' THEN section END AS section, COUNT(*) AS n
      FROM interactions WHERE occurred_at >= ? AND visitor_uuid IN (${visitors.map(() => "?").join(",")})
      GROUP BY uuid, type, CASE WHEN type = 'section' THEN section END`).all(cutoff, ...byId.keys()) as
      { uuid: string; type: EventType; section: Section | null; n: number }[];
    for (const { uuid, type, section, n } of groups) {
      const row = byId.get(uuid)!;
      row.byType[type] = (row.byType[type] ?? 0) + n;
      if (section) row.bySection[section] = n;
    }
  }
  return { visitors, hasMoreVisitors };
}

export function readDashboard(filters: Filters, now: number) {
  const { db, retentionDays } = store();
  const cutoff = now - retentionDays * DAY_MS;
  const params: SqlValue[] = [Math.max(cutoff, filters.from), filters.until];
  let where = "occurred_at >= ? AND occurred_at < ?";
  if (filters.type) { where += " AND type = ?"; params.push(filters.type); }
  if (filters.section) { where += " AND section = ?"; params.push(filters.section); }
  if (filters.visitor) { where += " AND visitor_uuid = ?"; params.push(filters.visitor); }
  const counts = "COUNT(*) AS events, COUNT(DISTINCT ip) AS ips, COUNT(CASE WHEN type = 'visit' THEN 1 END) AS visits";
  db.exec("BEGIN");
  try {
    const latest = db.prepare(`SELECT event_ref AS eventRef, visitor_uuid AS visitorUuid, ip, occurred_at AS occurredAt,
      type, path, section, target, user_agent AS userAgent, referer FROM interactions WHERE ${where}
      ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params, EVENTS_PER_PAGE + 1, (filters.eventsPage - 1) * EVENTS_PER_PAGE) as StoredEvent[];
    const hasMoreEvents = latest.length > EVENTS_PER_PAGE;
    if (hasMoreEvents) latest.pop();
    const data = {
      ...visitorRows(db, filters, cutoff, where, params), latest, hasMoreEvents,
      total: db.prepare(`SELECT ${counts} FROM interactions WHERE occurred_at >= ?`).get(cutoff) as Counts,
      period: db.prepare(`SELECT ${counts} FROM interactions WHERE ${where}`).get(...params) as Counts,
      daily: db.prepare(`SELECT strftime('%Y-%m-%d', occurred_at / 1000, 'unixepoch') AS date,
          COUNT(*) AS events, COUNT(CASE WHEN type = 'visit' THEN 1 END) AS visits
        FROM interactions WHERE ${where} GROUP BY date ORDER BY date`).all(...params) as DailyCounts[],
      sections: db.prepare(`SELECT section, COUNT(*) AS occurrences FROM interactions
        WHERE ${where} AND type = 'section' AND section IS NOT NULL
        GROUP BY section ORDER BY occurrences DESC, section`).all(...params) as SectionCount[],
      interactions: db.prepare(`SELECT type, target, COUNT(*) AS occurrences FROM interactions
        WHERE ${where} AND ${DELIBERATE} GROUP BY type, target ORDER BY occurrences DESC, type, target LIMIT 12`).all(...params) as InteractionCount[],
      referers: db.prepare(`SELECT referer, COUNT(*) AS occurrences FROM interactions
        WHERE ${where} AND type = 'visit' GROUP BY referer ORDER BY occurrences DESC, referer LIMIT 12`).all(...params) as RefererCount[],
    };
    db.exec("COMMIT");
    return data;
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export function deleteEvents(removal: Removal) {
  const { db } = store();
  switch (removal.kind) {
    case "events": return db.prepare(`DELETE FROM interactions WHERE event_ref IN (${removal.refs.map(() => "?").join(",")})`).run(...removal.refs).changes;
    case "visitor": return db.prepare("DELETE FROM interactions WHERE visitor_uuid = ?").run(removal.uuid).changes;
    case "identified": return db.prepare("DELETE FROM interactions WHERE visitor_uuid IS NOT NULL").run().changes;
    case "all": return db.prepare("DELETE FROM interactions").run().changes;
  }
}
