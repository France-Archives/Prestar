// Server/scripts/migrate.js
// Applies migrations/*.sql that have not run yet and records each one in schema_migrations.
// Usage: npm run migrate                (uses DATABASE_URL if set, else DB_* from Server/.env)
//        npm run migrate -- --baseline  (once, on a database that is already up to date but has no history)
import dotenv from "dotenv";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));
// The legacy signups table and users.student_id do not exist on a fresh database; the base schema covers them.
export const SKIP_ON_FRESH = new Set(["20261007_add_signup_proof_bytea.sql", "20261008_fix_users_student_id_default.sql"]);

export async function applyMigrations(db, { baseline = false, log = console.log } = {}) {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const record = (name) => db.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [name]);
  const applied = new Set((await db.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));

  if (applied.size === 0) {
    const { rows } = await db.query("SELECT to_regclass('public.users') IS NOT NULL AS has_tables");
    if (baseline) {
      for (const f of files) await record(f);
      log(`Baseline: marked ${files.length} migrations as already applied.`);
      return [];
    }
    if (rows[0].has_tables) {
      throw new Error("This database has tables but no migration history. If it already has every migration, run once with --baseline.");
    }
    for (const f of SKIP_ON_FRESH) { await record(f); applied.add(f); }
  }

  const ran = [];
  for (const file of files.filter((f) => !applied.has(f))) {
    // shortcut: most files manage their own BEGIN/COMMIT, so the record is written just after; a crash between the two re-runs that file.
    await db.query(await readFile(MIGRATIONS_DIR + file, "utf8"));
    await record(file);
    ran.push(file);
    log(`applied ${file}`);
  }
  log(ran.length ? `${ran.length} migration(s) applied.` : "Database is up to date.");
  return ran;
}

async function main() {
  dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });
  const ssl = process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined;
  const db = new pg.Client(process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL, ssl }
    : { user: process.env.DB_USER, password: process.env.DB_PASSWORD, host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), database: process.env.DB_NAME, ssl });
  await db.connect();
  try {
    await applyMigrations(db, { baseline: process.argv.includes("--baseline") });
  } catch (err) {
    console.error(`Migration stopped: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
