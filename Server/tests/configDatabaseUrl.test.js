import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionFromEnv } from "../config/config.js";

test("DATABASE_URL wins over DB_* and is split into its parts", () => {
  const env = { DATABASE_URL: "postgresql://prestar_user:p%40ss@dpg-abc-a/prestar", DB_NAME: "other" };
  assert.deepEqual(connectionFromEnv(env), { username: "prestar_user", password: "p@ss", database: "prestar", host: "dpg-abc-a", port: 5432 });
});

test("without DATABASE_URL the separate DB_* values are used", () => {
  const env = { DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "d", DB_HOST: "h", DB_PORT: "6543" };
  assert.deepEqual(connectionFromEnv(env), { username: "u", password: "p", database: "d", host: "h", port: 6543 });
});
