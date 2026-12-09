// Server/config/config.js
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { LIBRARY_TZ } from "../utils/libraryDate.js";
import { assertTestDatabase, isTestProcess } from "../utils/testDbGuard.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

// A hosted database gives one address (DATABASE_URL); it wins over the separate DB_* values, like scripts/migrate.js.
export function connectionFromEnv(env = process.env) {
  if (!env.DATABASE_URL) {
    return { username: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, host: env.DB_HOST, port: Number(env.DB_PORT || 5432) };
  }
  const url = new URL(env.DATABASE_URL);
  return {
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    host: url.hostname,
    port: Number(url.port || 5432),
  };
}

const config = {
  ...connectionFromEnv(),
  dialect: "postgres",
 // Gagamit lang ng SSL kung DB_SSL=true (hosted DB). Local Postgres: walang SSL.
dialectOptions: process.env.DB_SSL === "true"
  ? { ssl: { require: true, rejectUnauthorized: false } }
  : {},
  logging: false,
  // Session time zone: CURRENT_DATE and timestamptz::date (the borrow-eligibility trigger, the
  // due_date >= borrow_date::date check, report day buckets) then use the library's calendar day.
  timezone: LIBRARY_TZ,
};

for (const key of ["username", "password", "database", "host"]) {
  if (!config[key]) {
    throw new Error(`Missing required database environment value: ${key}`);
  }
}

if (isTestProcess()) {
  assertTestDatabase({
    dbName: config.database,
    databaseUrl: process.env.DATABASE_URL,
  });
}

export default config;