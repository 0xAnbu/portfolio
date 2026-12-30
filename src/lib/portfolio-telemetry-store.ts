import type { ClientEventType, EventType, Section } from "./portfolio-telemetry-events";
import type { PoolClient } from "pg";
import { DAY_MS, getRetentionDays, maintainTelemetry, transaction } from "./portfolio-telemetry-db";

type EventFields = {
  ip: string; occurredAt: number; path: string; section: Section | null;
  target: string | null; userAgent: string | null; referer: string | null;
};
export type StoredEvent = EventFields & { type: EventType; eventRef: string; visitorUuid: string | null };
type IncomingEvent = EventFields & { type: ClientEventType | "visit"; eventId: string; visitorUuid: string };

export const SORTS = ["ultima", "primera", "visitas", "acciones"] as const;
export type VisitorSort = (typeof SORTS)[number];
export type Filters = {
  from: number; until: number; type: EventType | null; section: Section | null;
  visitor: string | null; ip: string | null; sort: VisitorSort; visitorsPage: number; eventsPage: number;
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

export { DAY_MS, getRetentionDays };
export const VISITORS_PER_PAGE = 30;
export const EVENTS_PER_PAGE = 100;
const VISIT_IDLE_MS = 30 * 60_000;
const DELIBERATE = "type NOT IN ('visit', 'pageview', 'section')";
const visitorOrder: Record<VisitorSort, string> = {
  ultima: `"lastVisit" DESC NULLS LAST, "lastSeen" DESC`, primera: `"firstVisit" ASC NULLS LAST`,
  visitas: `visits DESC, "lastSeen" DESC`, acciones: `actions DESC, "lastSeen" DESC`,
};

export async function saveEvent(event: IncomingEvent) {
  await maintainTelemetry();
  const { eventId, visitorUuid, occurredAt, ip, path, userAgent, referer, section, target, type } = event;
  return transaction(async client => {
    // Serialize by receipt even if a retry arrives without its visitor cookie,
    // then by visitor to decide whether the event starts a new visit.
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($2, 0))
      FROM (SELECT pg_advisory_xact_lock(4, hashtext($1))) AS event_lock`, [eventId, visitorUuid]);
    await client.query("LOCK TABLE interactions IN ROW EXCLUSIVE MODE");
    const { rows: [result] } = await client.query<{ visitorUuid: string }>(`WITH receipt AS (
      INSERT INTO interaction_receipts (event_uuid, accepted_at)
      SELECT $1, $3 WHERE NOT EXISTS (SELECT 1 FROM interactions WHERE event_ref IN ($1, 'visit-' || $1))
      ON CONFLICT (event_uuid) DO NOTHING RETURNING 1
    ), entry AS (
      SELECT COALESCE((SELECT $3 - occurred_at >= $11 FROM interactions WHERE visitor_uuid = $2
        ORDER BY occurred_at DESC, id DESC LIMIT 1), true) AS starts_visit FROM receipt
    ), inserted AS (
      INSERT INTO interactions (ip, occurred_at, type, path, section, target, user_agent, referer, visitor_uuid, event_ref)
      SELECT $4, $3, event_type, $5, section, target, $6, referer, $2, event_ref FROM (
        SELECT 0 AS position, 'visit' AS event_type, NULL AS section, NULL AS target, NULL AS referer,
          'visit-' || $1 AS event_ref FROM entry WHERE starts_visit AND $10 <> 'visit'
        UNION ALL
        SELECT 1, CASE WHEN $10 = 'visit' AND NOT starts_visit THEN 'pageview' ELSE $10 END,
          $8, $9, $7, $1 FROM entry
      ) AS events ORDER BY position RETURNING visitor_uuid
    ) SELECT COALESCE((SELECT visitor_uuid FROM inserted LIMIT 1),
      (SELECT visitor_uuid FROM interactions WHERE event_ref = $1), $2) AS "visitorUuid"`,
    [eventId, visitorUuid, occurredAt, ip, path, userAgent, referer, section, target, type, VISIT_IDLE_MS]);
    return result.visitorUuid;
  });
}

async function visitorRows(db: PoolClient, filters: Filters, cutoff: number, where: string, params: (number | string)[]) {
  const n = params.length;
  const { rows: visitors } = await db.query<VisitorRow>(`WITH matching AS (
    SELECT DISTINCT visitor_uuid FROM interactions WHERE visitor_uuid IS NOT NULL AND ${where}
  ), summary AS (
    SELECT visitor_uuid AS uuid, MIN(occurred_at) FILTER (WHERE type = 'visit') AS "firstVisit",
      MAX(occurred_at) FILTER (WHERE type = 'visit') AS "lastVisit",
      MAX(occurred_at) AS "lastSeen", COUNT(*) FILTER (WHERE type = 'visit') AS visits,
      COUNT(*) FILTER (WHERE ${DELIBERATE}) AS actions, COUNT(*) FILTER (WHERE type = 'topology') AS topology
    FROM interactions WHERE visitor_uuid IN (SELECT visitor_uuid FROM matching) AND occurred_at >= $${n + 1}
    GROUP BY visitor_uuid
  ) SELECT summary.*, last.ip, last.user_agent AS "userAgent" FROM summary
  JOIN LATERAL (
    SELECT ip, user_agent FROM interactions WHERE visitor_uuid = summary.uuid ORDER BY occurred_at DESC, id DESC LIMIT 1
  ) AS last ON true ORDER BY ${visitorOrder[filters.sort]}, uuid LIMIT $${n + 2} OFFSET $${n + 3}`,
    [...params, cutoff, VISITORS_PER_PAGE + 1, (filters.visitorsPage - 1) * VISITORS_PER_PAGE],
  );
  const hasMoreVisitors = visitors.length > VISITORS_PER_PAGE;
  if (hasMoreVisitors) visitors.pop();
  if (visitors.length) {
    const byId = new Map(visitors.map(row => {
      row.byType = {}; row.bySection = {};
      return [row.uuid, row];
    }));
    const { rows: groups } = await db.query<{ uuid: string; type: EventType; section: Section | null; n: number }>(
      `SELECT visitor_uuid AS uuid, type, CASE WHEN type = 'section' THEN section END AS section, COUNT(*) AS n
      FROM interactions WHERE occurred_at >= $1 AND visitor_uuid = ANY ($2::text[])
      GROUP BY uuid, type, CASE WHEN type = 'section' THEN section END`, [cutoff, [...byId.keys()]]);
    for (const { uuid, type, section, n } of groups) {
      const row = byId.get(uuid)!;
      row.byType[type] = (row.byType[type] ?? 0) + n;
      if (section) row.bySection[section] = n;
    }
  }
  return { visitors, hasMoreVisitors };
}

export async function readDashboard(filters: Filters, now: number) {
  await maintainTelemetry();
  const cutoff = now - getRetentionDays() * DAY_MS;
  const params: (number | string)[] = [Math.max(cutoff, filters.from), filters.until];
  let where = "occurred_at >= $1 AND occurred_at < $2";
  if (filters.type) where += ` AND type = $${params.push(filters.type)}`;
  if (filters.section) where += ` AND section = $${params.push(filters.section)}`;
  if (filters.visitor) where += ` AND visitor_uuid = $${params.push(filters.visitor)}`;
  if (filters.ip) where += ` AND ip = $${params.push(filters.ip)}`;
  const counts = "COUNT(*) AS events, COUNT(DISTINCT ip) AS ips, COUNT(*) FILTER (WHERE type = 'visit') AS visits";
  return transaction(async db => {
    const n = params.length;
    const { rows: latest } = await db.query<StoredEvent>(`SELECT event_ref AS "eventRef", visitor_uuid AS "visitorUuid",
      ip, occurred_at AS "occurredAt", type, path, section, target, user_agent AS "userAgent", referer
      FROM interactions WHERE ${where} ORDER BY occurred_at DESC, id DESC LIMIT $${n + 1} OFFSET $${n + 2}`,
    [...params, EVENTS_PER_PAGE + 1, (filters.eventsPage - 1) * EVENTS_PER_PAGE]);
    const hasMoreEvents = latest.length > EVENTS_PER_PAGE;
    if (hasMoreEvents) latest.pop();
    return {
      ...await visitorRows(db, filters, cutoff, where, params), latest, hasMoreEvents,
      total: (await db.query<Counts>(`SELECT ${counts} FROM interactions WHERE occurred_at >= $1`, [cutoff])).rows[0],
      period: (await db.query<Counts>(`SELECT ${counts} FROM interactions WHERE ${where}`, params)).rows[0],
      daily: (await db.query<DailyCounts>(`SELECT to_char(to_timestamp(occurred_at / 1000) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
          COUNT(*) AS events, COUNT(*) FILTER (WHERE type = 'visit') AS visits
        FROM interactions WHERE ${where} GROUP BY date ORDER BY date`, params)).rows,
      sections: (await db.query<SectionCount>(`SELECT section, COUNT(*) AS occurrences FROM interactions
        WHERE ${where} AND type = 'section' AND section IS NOT NULL
        GROUP BY section ORDER BY occurrences DESC, section`, params)).rows,
      interactions: (await db.query<InteractionCount>(`SELECT type, target, COUNT(*) AS occurrences FROM interactions
        WHERE ${where} AND ${DELIBERATE} GROUP BY type, target
        ORDER BY occurrences DESC, type, target NULLS FIRST LIMIT 12`, params)).rows,
      referers: (await db.query<RefererCount>(`SELECT referer, COUNT(*) AS occurrences FROM interactions
        WHERE ${where} AND type = 'visit' GROUP BY referer
        ORDER BY occurrences DESC, referer NULLS FIRST LIMIT 12`, params)).rows,
    };
  }, true);
}

export async function deleteEvents(removal: Removal) {
  return transaction(async db => {
    await db.query("LOCK TABLE interactions IN SHARE ROW EXCLUSIVE MODE");
    switch (removal.kind) {
      case "events": return (await db.query("DELETE FROM interactions WHERE event_ref = ANY ($1::text[])", [removal.refs])).rowCount!;
      case "visitor": return (await db.query("DELETE FROM interactions WHERE visitor_uuid = $1", [removal.uuid])).rowCount!;
      case "identified": return (await db.query("DELETE FROM interactions WHERE visitor_uuid IS NOT NULL")).rowCount!;
      case "all": return (await db.query("DELETE FROM interactions")).rowCount!;
    }
  });
}
