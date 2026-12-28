import { closeSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Called only by the Node ingress, before any request can reach a route.
export function openTelemetry(projectRoot) {
  const configured = process.env.INTERACTIONS_DB_PATH;
  const path = resolve(configured || join(homedir(), ".local", "share", "portfolio", "interactions.sqlite"));
  const fromRoot = relative(projectRoot, path);
  if ((configured && !isAbsolute(configured)) || !fromRoot ||
      (!isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`))) {
    throw new Error("INTERACTIONS_DB_PATH debe apuntar a un archivo absoluto fuera del proyecto.");
  }
  const rawDays = process.env.INTERACTIONS_RETENTION_DAYS || "30";
  const retentionDays = Number(rawDays);
  if (!/^\d+$/.test(rawDays) || retentionDays < 1 || retentionDays > 365) {
    throw new Error("INTERACTIONS_RETENTION_DAYS debe ser un entero de 1 a 365.");
  }

  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  closeSync(openSync(path, "a", 0o600));
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout = 1500; PRAGMA secure_delete = ON;");
  if (db.prepare("PRAGMA journal_mode = WAL").get().journal_mode !== "wal") {
    throw new Error("La base de interacciones requiere un volumen compatible con SQLite WAL.");
  }
  const { user_version: version } = db.prepare("PRAGMA user_version").get();
  if (version > 2) throw new Error("La base de interacciones usa un esquema más reciente.");
  if (version === 0) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS interactions (
        id INTEGER PRIMARY KEY,
        ip TEXT NOT NULL,
        occurred_at INTEGER NOT NULL,
        type TEXT NOT NULL,
        path TEXT NOT NULL,
        section TEXT,
        target TEXT,
        user_agent TEXT,
        referer TEXT
      ) STRICT;
      CREATE INDEX IF NOT EXISTS interactions_time ON interactions (occurred_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS interactions_type_time ON interactions (type, occurred_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS interactions_section_time ON interactions (section, occurred_at DESC, id DESC);
      PRAGMA user_version = 1;
      COMMIT;
    `);
  }
  if (version < 2) {
    db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE interactions ADD COLUMN visitor_uuid TEXT;
      ALTER TABLE interactions ADD COLUMN event_ref TEXT;
      UPDATE interactions SET event_ref = 'legacy-' || id;
      CREATE UNIQUE INDEX interactions_event_ref ON interactions (event_ref);
      CREATE INDEX interactions_visitor_time ON interactions (visitor_uuid, occurred_at DESC, id DESC) WHERE visitor_uuid IS NOT NULL;
      CREATE TABLE interaction_receipts (
        event_uuid TEXT PRIMARY KEY NOT NULL,
        accepted_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX interaction_receipts_time ON interaction_receipts (accepted_at);
      PRAGMA user_version = 2;
      COMMIT;
    `);
  }
  return { db, retentionDays };
}
