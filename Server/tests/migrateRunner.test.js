// scripts/migrate.js decisions, with a fake pg client (no database needed).
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyMigrations, SKIP_ON_FRESH } from "../scripts/migrate.js";

const files = (await readdir(fileURLToPath(new URL("../migrations/", import.meta.url)))).filter((f) => f.endsWith(".sql")).sort();

function fakeDb({ applied = [], hasTables = false } = {}) {
  const recorded = [...applied];
  const ranSql = [];
  return {
    recorded, ranSql,
    async query(sql, params) {
      if (sql.startsWith("CREATE TABLE IF NOT EXISTS schema_migrations")) return { rows: [] };
      if (sql.startsWith("SELECT name FROM schema_migrations")) return { rows: recorded.map((name) => ({ name })) };
      if (sql.startsWith("SELECT to_regclass")) return { rows: [{ has_tables: hasTables }] };
      if (sql.startsWith("INSERT INTO schema_migrations")) { recorded.push(params[0]); return { rows: [] }; }
      ranSql.push(sql);
      return { rows: [] };
    },
  };
}
const quiet = { log: () => {} };

test("MR1: fresh database runs every file except the legacy ones, and records all", async () => {
  const db = fakeDb();
  const ran = await applyMigrations(db, quiet);
  assert.deepEqual(ran, files.filter((f) => !SKIP_ON_FRESH.has(f)));
  assert.deepEqual([...db.recorded].sort(), files);
});

test("MR2: only files not yet recorded run, in order", async () => {
  const db = fakeDb({ applied: files.slice(0, -2) });
  assert.deepEqual(await applyMigrations(db, quiet), files.slice(-2));
  assert.deepEqual(await applyMigrations(db, quiet), [], "second run does nothing");
});

test("MR3: existing tables without history are refused (no SQL run)", async () => {
  const db = fakeDb({ hasTables: true });
  await assert.rejects(applyMigrations(db, quiet), /--baseline/);
  assert.equal(db.ranSql.length, 0);
});

test("MR4: --baseline records every file without running any", async () => {
  const db = fakeDb({ hasTables: true });
  assert.deepEqual(await applyMigrations(db, { ...quiet, baseline: true }), []);
  assert.deepEqual([...db.recorded].sort(), files);
  assert.equal(db.ranSql.length, 0);
});

test("MR5: a failing file is not recorded and stops the run", async () => {
  const db = fakeDb({ applied: files.slice(0, -2) });
  let calls = 0;
  const query = db.query.bind(db);
  db.query = async (sql, params) => {
    if (!/^(CREATE TABLE IF NOT EXISTS schema_migrations|SELECT|INSERT)/.test(sql) && ++calls === 1) throw new Error("syntax error");
    return query(sql, params);
  };
  await assert.rejects(applyMigrations(db, quiet), /syntax error/);
  assert.ok(!db.recorded.includes(files.at(-2)) && !db.recorded.includes(files.at(-1)));
});
