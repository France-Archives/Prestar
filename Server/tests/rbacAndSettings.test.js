// Server/tests/rbacAndSettings.test.js — no database needed
import assert from "node:assert/strict";
import test from "node:test";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { EDITABLE_SETTINGS, MAX_ACTIVE_BORROWS } from "../config/libraryRules.js";
import * as rules from "../config/libraryRules.js";

function run(middleware, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ statusCode: this.statusCode, body, nextCalled: false }); return this; },
    };
    middleware(req, res, () => resolve({ statusCode: 200, nextCalled: true }));
  });
}

test("requirePermission allows any one of the listed permissions", async () => {
  const req = { user: { id: 1 }, access: { roles: [], permissions: ["CIRCULATION", "FINE_PAYMENT"] } };
  assert.equal((await run(requirePermission("FINE_WAIVE", "FINE_PAYMENT"), req)).nextCalled, true);
});

test("requirePermission refuses a user without the permission and an anonymous request", async () => {
  const librarian = { user: { id: 2 }, access: { roles: [], permissions: ["CIRCULATION"] } };
  assert.equal((await run(requirePermission("FINE_WAIVE"), librarian)).statusCode, 403);
  assert.equal((await run(requirePermission("FINE_WAIVE"), {})).statusCode, 401);
});

test("editable settings update the live library-rule bindings", () => {
  const def = EDITABLE_SETTINGS.MAX_ACTIVE_COMMITMENTS;
  const original = MAX_ACTIVE_BORROWS;
  def.set(original + 5);
  assert.equal(rules.MAX_ACTIVE_BORROWS, original + 5);
  def.set(original);
  assert.equal(rules.MAX_ACTIVE_BORROWS, original);
  for (const [key, d] of Object.entries(EDITABLE_SETTINGS)) {
    assert.ok(d.get() >= d.min && d.get() <= d.max, `${key} default out of range`);
  }
});
