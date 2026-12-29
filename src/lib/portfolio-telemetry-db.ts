import { createHash } from "node:crypto";
import { Pool, types, type PoolClient } from "pg";

export const DAY_MS = 86_400_000;

let pool: Pool | undefined;
function database() {
  if (!pool) {
    const connectionString = process.env.INTERACTIONS_DATABASE_URL;
    if (!connectionString) throw new Error("Falta INTERACTIONS_DATABASE_URL.");
    pool = new Pool({
      connectionString,
      max: 4,
      connectionTimeoutMillis: 5_000,
      query_timeout: 7_000,
      allowExitOnIdle: true,
      types: {
        getTypeParser: (oid, format) => oid === types.builtins.INT8 && format !== "binary"
          ? Number : types.getTypeParser(oid, format),
      },
    });
    pool.on("error", () => console.error("Se perdió una conexión inactiva de interacciones."));
  }
  return pool;
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>, snapshot = false): Promise<T> {
  const client = await database().connect();
  let discard = false;
  try {
    await client.query(`${snapshot ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN ISOLATION LEVEL READ COMMITTED"};
      SET LOCAL statement_timeout = '5s';
      SET LOCAL lock_timeout = '2s';
      SET LOCAL idle_in_transaction_session_timeout = '5s'`);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); }
    catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function getRetentionDays() {
  const raw = process.env.INTERACTIONS_RETENTION_DAYS || "30";
  const days = Number(raw);
  if (!/^\d+$/.test(raw) || days < 1 || days > 365) {
    throw new Error("INTERACTIONS_RETENTION_DAYS debe ser un entero de 1 a 365.");
  }
  return days;
}

// A durable gate shared by all functions. SKIP LOCKED keeps other requests from
// queuing behind maintenance; bounded batches catch up on following requests.
let nextMaintenanceCheck = 0;
export async function maintainTelemetry() {
  const now = Date.now();
  if (now < nextMaintenanceCheck) return;
  const retention = getRetentionDays();
  nextMaintenanceCheck = now + 60_000;
  try {
    await transaction(client => client.query(`WITH gate AS (
        SELECT singleton FROM interaction_maintenance WHERE next_run <= statement_timestamp()
        FOR UPDATE SKIP LOCKED
      ), events AS (
        DELETE FROM interactions WHERE id IN (
          SELECT id FROM interactions WHERE occurred_at < $1 AND EXISTS (SELECT 1 FROM gate)
          ORDER BY occurred_at, id LIMIT 5000 FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      ), receipts AS (
        DELETE FROM interaction_receipts WHERE event_uuid IN (
          SELECT event_uuid FROM interaction_receipts WHERE accepted_at < $2 AND EXISTS (SELECT 1 FROM gate)
          ORDER BY accepted_at LIMIT 5000 FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      ), sessions AS (
        DELETE FROM interaction_sessions WHERE token_hash IN (
          SELECT token_hash FROM interaction_sessions WHERE expires_at <= statement_timestamp()
          AND EXISTS (SELECT 1 FROM gate) ORDER BY expires_at LIMIT 5000 FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      ), rate_limits AS (
        DELETE FROM interaction_rate_limits WHERE (window_end, scope, client_hash) IN (
          SELECT window_end, scope, client_hash FROM interaction_rate_limits
          WHERE window_end <= floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint
          AND EXISTS (SELECT 1 FROM gate) ORDER BY window_end LIMIT 5000 FOR UPDATE SKIP LOCKED
        ) RETURNING 1
      ) UPDATE interaction_maintenance SET next_run = statement_timestamp() + CASE
        WHEN GREATEST((SELECT COUNT(*) FROM events), (SELECT COUNT(*) FROM receipts),
          (SELECT COUNT(*) FROM sessions), (SELECT COUNT(*) FROM rate_limits)) = 5000 THEN INTERVAL '1 minute'
        ELSE INTERVAL '1 hour' END WHERE singleton IN (SELECT singleton FROM gate)`,
    [now - retention * DAY_MS, now - DAY_MS]));
  } catch {
    console.error("No se pudo aplicar la retención de interacciones.");
  }
}

export async function consumeRateLimit(scope: string, client: string, perClient: number, total: number, windowMs: number): Promise<number | undefined> {
  await maintainTelemetry();
  const hash = createHash("sha256").update(scope).update("\0").update(client).digest("hex");
  return transaction(async connection => {
    // The total budget already serializes accepted requests in this scope.
    await connection.query("SELECT pg_advisory_xact_lock(2, hashtext($1))", [scope]);
    const { rows: [result] } = await connection.query<{ retry: number }>(`WITH clock AS (
        SELECT floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint AS now_ms
      ), active_window AS (
        SELECT now_ms, (now_ms / $5::bigint + 1) * $5::bigint AS window_end FROM clock
      ), keys AS (
        SELECT window_end, now_ms, encode(sha256(convert_to($2 || ':' || window_end::text, 'UTF8')), 'hex') AS client_hash
        FROM active_window
      ), charged AS (
        INSERT INTO interaction_rate_limits (window_end, scope, client_hash, used)
        SELECT keys.window_end, $1, counter.key, 1 FROM keys
        CROSS JOIN LATERAL (VALUES (''), (keys.client_hash)) AS counter(key)
        WHERE COALESCE((SELECT used FROM interaction_rate_limits
          WHERE window_end = keys.window_end AND scope = $1 AND client_hash = ''), 0) < $4
          AND COALESCE((SELECT used FROM interaction_rate_limits
          WHERE window_end = keys.window_end AND scope = $1 AND client_hash = keys.client_hash), 0) < $3
        ON CONFLICT (window_end, scope, client_hash) DO UPDATE SET used = interaction_rate_limits.used + 1
        RETURNING 1
      ) SELECT ceil((window_end - now_ms) / 1000.0)::integer AS retry FROM keys
      WHERE NOT EXISTS (SELECT 1 FROM charged)`, [scope, hash, perClient, total, windowMs]);
    return result?.retry;
  });
}

export async function createSession(tokenHash: string): Promise<void> {
  await maintainTelemetry();
  await transaction(client => client.query(`INSERT INTO interaction_sessions (token_hash, expires_at)
    VALUES ($1, statement_timestamp() + INTERVAL '30 minutes')`, [tokenHash]));
}

export async function hasSession(tokenHash: string): Promise<boolean> {
  return transaction(async client => {
    const { rowCount } = await client.query(`SELECT 1 FROM interaction_sessions
      WHERE token_hash = $1 AND expires_at > statement_timestamp()`, [tokenHash]);
    return rowCount === 1;
  }, true);
}

export async function revokeSession(tokenHash: string): Promise<void> {
  await transaction(client => client.query("DELETE FROM interaction_sessions WHERE token_hash = $1", [tokenHash]));
}
