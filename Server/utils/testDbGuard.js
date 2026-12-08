// Server/utils/testDbGuard.js
// Guards against running tests against any database whose name does not end in "_test".

export function databaseNameFromUrl(databaseUrl) {
  if (!databaseUrl) return null;
  try {
    const parsed = new URL(databaseUrl);
    return decodeURIComponent(parsed.pathname.replace(/^\/+/, "")) || null;
  } catch {
    return null;
  }
}

export function isTestProcess() {
  if (process.env.NODE_ENV === "test") return true;
  if (process.env.NODE_TEST_CONTEXT) return true;
  if (process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test-"))) return true;
  if (process.argv.some((arg) => /(?:^|[\\/])[^\\/]+\.test\.[cm]?js$/i.test(arg))) return true;
  return false;
}

export function assertTestDatabase({ dbName, databaseUrl } = {}) {
  if (!dbName || !String(dbName).endsWith("_test")) {
    throw new Error(
      `Refusing to run tests against "${dbName ?? ""}": DB_NAME must end in "_test".`,
    );
  }

  if (databaseUrl) {
    const urlDbName = databaseNameFromUrl(databaseUrl);
    if (!urlDbName || !urlDbName.endsWith("_test")) {
      throw new Error(
        `Refusing to run tests with DATABASE_URL targeting "${urlDbName ?? "unknown"}": database name must end in "_test".`,
      );
    }
  }
}
