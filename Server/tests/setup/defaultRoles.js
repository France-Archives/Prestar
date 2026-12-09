// Test-only preload (node --import). Tests insert users with User.create directly; the app's own
// creation paths (signup, admin create, scripts/createAdmin.js) always assign RBAC roles, so give
// test users the default role for their account type. Librarians get LIBRARIAN_FULL so the older
// suites written before RBAC keep catalog access.
import { User, UserRole, sequelize } from "../../models/index.js";
import { assignRoles } from "../../services/rbacService.js";
import { after } from "node:test";
import { assertTestDatabase } from "../../utils/testDbGuard.js";

// Tests create and delete rows freely: never let them near a real database (npm run test:db creates the _test one).
assertTestDatabase({
  dbName: sequelize.getDatabaseName(),
  databaseUrl: process.env.DATABASE_URL,
});

const TEST_ROLE = { Student: "STUDENT", Librarian: "LIBRARIAN_FULL", Admin: "ADMIN" };

User.addHook("afterCreate", "testDefaultRoles", async (user, options) => {
  const code = TEST_ROLE[user.role];
  if (!code) return;
  const give = async (transaction) => {
    if (await UserRole.count({ where: { user_id: user.user_id }, transaction })) return;
    await assignRoles(user.user_id, { accountType: user.role, roleCodes: [code], transaction });
  };
  // Inside a transaction the app assigns its own roles before commit; only fill in if it didn't.
  if (options.transaction) options.transaction.afterCommit(() => give(null));
  else await give(null);
});

// Release the pool when a file's tests finish so the process exits now, not after the 10s idle timeout.
// Files that close it themselves make this a no-op.
after(() => sequelize.close().catch(() => {}));
