import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

export class MigrationError extends Error {}

export async function withMigrationLock(work) {
  const connectionString = process.env.INTERACTIONS_DATABASE_URL;
  if (!connectionString) throw new MigrationError("Falta INTERACTIONS_DATABASE_URL.");
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
  client.on("error", () => {}); // The next query rejects if the connection drops between statements.
  try {
    await client.connect();
    await client.query(`BEGIN ISOLATION LEVEL READ COMMITTED;
      SET LOCAL statement_timeout = '30s';
      SET LOCAL lock_timeout = '10s';
      SET LOCAL idle_in_transaction_session_timeout = '30s';
      SELECT pg_advisory_xact_lock(3, 0)`);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } finally {
    // Closing a connection with an open transaction rolls it back.
    await client.end();
  }
}

export function reportMigrationError(error) {
  const code = /^[A-Z0-9]{5}$/.test(error?.code) ? ` (${error.code})` : "";
  console.error(error instanceof MigrationError ? error.message : `Falló la operación de migración${code}. No se muestran datos de conexión ni de las filas.`);
  process.exitCode = 1;
}

async function migrate() {
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory)).filter(name => /^\d{3}-[a-z][a-z-]*\.sql$/.test(name)).sort();
  const plan = await Promise.all(files.map(async (name, index) => {
    const version = Number(name.slice(0, 3));
    if (version !== index + 1) throw new MigrationError("Las versiones de migración deben ser consecutivas.");
    const sql = await readFile(new URL(name, directory), "utf8");
    return { version, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
  if (!plan.length) throw new MigrationError("No se encontraron migraciones.");
  const count = await withMigrationLock(async client => {
    await client.query(`CREATE TABLE IF NOT EXISTS interaction_schema_migrations (
      version integer PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT statement_timestamp()
    )`);
    const { rows } = await client.query("SELECT version, checksum FROM interaction_schema_migrations ORDER BY version");
    if (rows.some(({ version, checksum }, i) => plan[i]?.version !== version || plan[i].checksum !== checksum)) {
      throw new MigrationError("La base tiene migraciones desconocidas o modificadas.");
    }
    for (let i = rows.length; i < plan.length; i++) {
      const { version, sql, checksum } = plan[i];
      await client.query(sql);
      await client.query("INSERT INTO interaction_schema_migrations (version, checksum) VALUES ($1, $2)", [version, checksum]);
    }
    return plan.length - rows.length;
  });
  console.log(`Migraciones aplicadas: ${count}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) reportMigrationError(new MigrationError("Uso: node scripts/migrate.mjs"));
  else await migrate().catch(reportMigrationError);
}
