import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { MigrationError, reportMigrationError, withMigrationLock } from "./migrate.mjs";

const eventFields = "ip, occurred_at, type, path, section, target, user_agent, referer, visitor_uuid, event_ref";
const receiptFields = "event_uuid, accepted_at";

function reader(db, sql) {
  const query = db.prepare(sql);
  query.setReadBigInts(true);
  return function* () {
    for (const row of query.iterate()) {
      const normalized = { ...row };
      for (const name in normalized) {
        if (typeof normalized[name] === "bigint") normalized[name] = String(normalized[name]);
      }
      yield normalized;
    }
  };
}

async function copyRows(client, rows, sql, verify) {
  let count = 0;
  let batch = [];
  async function flush() {
    const { rows: inserted } = await client.query(sql, [JSON.stringify(batch)]);
    if (inserted.length !== batch.length || inserted.some((row, i) => !verify(row, batch[i]))) {
      throw new MigrationError("Las filas copiadas no coinciden con la copia de SQLite.");
    }
    count += inserted.length;
    batch = [];
  }
  for (const row of rows()) {
    batch.push(row);
    if (batch.length === 500) await flush();
  }
  if (batch.length) await flush();
  return count;
}

async function importSnapshot(snapshot) {
  if (snapshot.prepare("PRAGMA quick_check").get().quick_check !== "ok") {
    throw new MigrationError("La copia de SQLite no pasó la comprobación de integridad.");
  }
  const { user_version: version } = snapshot.prepare("PRAGMA user_version").get();
  if (version !== 1 && version !== 2) throw new MigrationError("Solo se pueden importar bases SQLite v1 o v2.");
  const events = reader(snapshot, version === 1
    ? `SELECT id, ip, occurred_at, type, path, section, target, user_agent, referer,
        NULL AS visitor_uuid, 'legacy-' || id AS event_ref FROM interactions ORDER BY id`
    : `SELECT id, ${eventFields} FROM interactions ORDER BY id`);
  const receipts = version === 1 ? () => [] : reader(snapshot,
    `SELECT ${receiptFields} FROM interaction_receipts ORDER BY event_uuid COLLATE BINARY`);
  const digest = createHash("sha256").update(`portfolio-sqlite-v${version}\n`);
  let eventCount = 0, receiptCount = 0;
  for (const row of events()) { digest.update(JSON.stringify(row)).update("\n"); eventCount++; }
  digest.update("receipts\n");
  for (const row of receipts()) { digest.update(JSON.stringify(row)).update("\n"); receiptCount++; }
  const fingerprint = digest.digest("hex");

  const copied = await withMigrationLock(async client => {
    const { rows: [prior] } = await client.query("SELECT fingerprint FROM interaction_sqlite_import");
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new MigrationError("El destino ya recibió una copia de SQLite distinta.");
      return false;
    }
    await client.query("LOCK TABLE interactions, interaction_receipts IN SHARE ROW EXCLUSIVE MODE");
    const { rows: [before] } = await client.query(`SELECT EXISTS (SELECT 1 FROM interactions)
      OR EXISTS (SELECT 1 FROM interaction_receipts) AS has_data`);
    if (before.has_data) throw new MigrationError("El destino debe estar vacío antes de importar SQLite.");
    // Re-create the legacy tie-break order using destination-generated IDs.
    const insertedEvents = await copyRows(client, events, `WITH inserted AS (
        INSERT INTO interactions (${eventFields}) SELECT ${eventFields}
        FROM jsonb_to_recordset($1::jsonb) AS source(id bigint, ip text, occurred_at bigint, type text, path text,
          section text, target text, user_agent text, referer text, visitor_uuid text, event_ref text)
        ORDER BY id RETURNING id, ${eventFields}
      ) SELECT ${eventFields} FROM inserted ORDER BY id`, (row, { id, ...expected }) => isDeepStrictEqual(row, expected));
    const insertedReceipts = await copyRows(client, receipts, `WITH inserted AS (
        INSERT INTO interaction_receipts (${receiptFields}) SELECT ${receiptFields}
        FROM jsonb_to_recordset($1::jsonb) AS source(event_uuid text, accepted_at bigint) RETURNING ${receiptFields}
      ) SELECT ${receiptFields} FROM inserted ORDER BY event_uuid COLLATE "C"`, isDeepStrictEqual);
    const { rows: [after] } = await client.query(`SELECT (SELECT COUNT(*) FROM interactions) AS events,
      (SELECT COUNT(*) FROM interaction_receipts) AS receipts`);
    if (insertedEvents !== eventCount || insertedReceipts !== receiptCount ||
        after.events !== String(eventCount) || after.receipts !== String(receiptCount)) {
      throw new MigrationError("Los totales copiados no coinciden con la copia de SQLite.");
    }
    // Do not reinsert any event or receipt from this snapshot on retries, even
    // if ordinary retention or an administrator has since deleted it.
    await client.query("INSERT INTO interaction_sqlite_import (fingerprint) VALUES ($1)", [fingerprint]);
    return true;
  });
  console.log(copied ? `Filas verificadas: ${eventCount} interacciones y ${receiptCount} recibos.` : "Esta copia de SQLite ya se importó; no se modificaron datos.");
}

async function importLegacy() {
  const [path] = process.argv.slice(2);
  if (process.argv.length !== 3 || !isAbsolute(path)) {
    throw new MigrationError("Uso: node scripts/migrate-sqlite.mjs /ruta/absoluta/interactions.sqlite");
  }
  if (!process.env.INTERACTIONS_DATABASE_URL) throw new MigrationError("Falta INTERACTIONS_DATABASE_URL.");
  const temporary = await mkdtemp(join(tmpdir(), "portfolio-sqlite-"));
  try {
    const destination = join(temporary, "snapshot.sqlite");
    await writeFile(destination, "", { flag: "wx", mode: 0o600 });
    const source = new DatabaseSync(path, { readOnly: true });
    try { await backup(source, destination); }
    finally { source.close(); }
    const snapshot = new DatabaseSync(destination, { readOnly: true });
    try { await importSnapshot(snapshot); }
    finally { snapshot.close(); }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

await importLegacy().catch(reportMigrationError);
