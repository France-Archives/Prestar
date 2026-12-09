// Server/config/config.js
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { LIBRARY_TZ } from "../utils/libraryDate.js";
import { assertTestDatabase, isTestProcess } from "../utils/testDbGuard.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const config = {
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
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