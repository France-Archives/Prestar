// Server/scripts/createTestDb.js
// Drops and recreates the isolated test database (TEST_DB_NAME, default `${DB_NAME}_test`)
// and applies migrations/*.sql in order. Only ever touches a database whose name ends in _test.
import dotenv from "dotenv";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

// The legacy signups table and users.student_id do not exist on a fresh database; the base schema covers them.
const SKIP = new Set(["20261007_add_signup_proof_bytea.sql", "20261008_fix_users_student_id_default.sql"]);

const baseName = (process.env.DB_NAME || "").replace(/_test$/, "");
const testDb = process.env.TEST_DB_NAME || `${baseName}_test`;
if (!/^[a-z0-9_]+_test$/i.test(testDb)) {
  throw new Error(`Refusing to recreate "${testDb}": the test database name must end in _test.`);
}

const connection = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined,
};

const admin = new pg.Client({ ...connection, database: "postgres" });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
await admin.query(`CREATE DATABASE "${testDb}"`);
await admin.end();

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql") && !SKIP.has(f)).sort();

const db = new pg.Client({ ...connection, database: testDb });
await db.connect();
try {
  for (const file of files) {
    await db.query(await readFile(migrationsDir + file, "utf8"));
    console.log(`applied ${file}`);
  }
} finally {
  await db.end();
}
console.log(`Test database "${testDb}" is ready.`);
