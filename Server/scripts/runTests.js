// Server/scripts/runTests.js
// Cross-platform (Windows + POSIX) test runner that forces an isolated *_test database.
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertTestDatabase } from "../utils/testDbGuard.js";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
const envParsed = dotenv.config({ path: path.join(serverDir, ".env") }).parsed ?? {};

const testDbName = (process.env.TEST_DB_NAME || "prestar_test").trim();

function withTestDbInUrl(rawUrl, dbName) {
  if (!rawUrl) return undefined;
  const parsed = new URL(rawUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

const rawDatabaseUrl = process.env.DATABASE_URL ?? envParsed.DATABASE_URL;
const testDatabaseUrl = rawDatabaseUrl ? withTestDbInUrl(rawDatabaseUrl, testDbName) : undefined;

assertTestDatabase({ dbName: testDbName, databaseUrl: testDatabaseUrl });

const extraArgs = process.argv.slice(2);
const testFiles = extraArgs.length > 0
  ? extraArgs
  : fs
      .readdirSync(path.join(serverDir, "tests"))
      .filter((name) => name.endsWith(".test.js"))
      .sort()
      .map((name) => path.join("tests", name));

const childEnv = {
  ...process.env,
  NODE_ENV: "test",
  GMAIL_REFRESH_TOKEN: "",
  DB_NAME: testDbName,
  ...(testDatabaseUrl ? { DATABASE_URL: testDatabaseUrl } : {}),
};

const result = spawnSync(
  process.execPath,
  [
    "--import", "./tests/setup/defaultRoles.js",
    "--import", "./tests/setup/fakeDrive.js",
    "--import", "./tests/setup/fakeXendit.js",
    "--test-concurrency=1",
    "--test",
    ...testFiles,
  ],
  {
    cwd: serverDir,
    env: childEnv,
    stdio: "inherit",
  },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
