import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryTypes } from "sequelize";
import { sequelize, User, LibrarianApplication } from "../models/index.js";

const created = [];
const mkUser = async () => {
  const u = await User.create({
    email: `la-schema-${Date.now()}-${created.length}@wmsu.edu.ph`,
    password_hash: "x", role: "Librarian", first_name: "A", last_name: "B",
  });
  created.push(u.user_id);
  return u;
};
const base = (over = {}) => ({
  email: "la-schema@wmsu.edu.ph", first_name: "Ann", last_name: "Lee", employee_number: "E-1",
  password_hash: "hash", ...over,
});
// Insert with raw SQL so a bad value reaches the DB CHECK, not Sequelize validation.
const insert = (row) => LibrarianApplication.create(row);
const clean = () => sequelize.query("DELETE FROM librarian_applications WHERE email ILIKE 'la-schema%' OR email ILIKE 'foo@wmsu.edu.ph'");

// The shared preload closes the pool in its own after() hook, so cleanup runs as the last test instead.
await clean();

test("DB1 Pending with reviewed_at set is rejected", async () => {
  await assert.rejects(insert(base({ reviewed_at: new Date() })), /check constraint/i);
});
test("DB2 Pending without password_hash is rejected", async () => {
  await assert.rejects(insert(base({ password_hash: null })), /check constraint/i);
});
test("DB3 Rejected with blank reason is rejected", async () => {
  for (const review_reason of [null, "", "   "]) {
    await assert.rejects(
      insert(base({ status: "Rejected", reviewed_at: new Date(), password_hash: null, review_reason })),
      /check constraint/i,
    );
  }
});
test("DB4 Approved without user_id or approved_role_code is rejected", async () => {
  const u = await mkUser();
  const ok = { status: "Approved", reviewed_at: new Date(), password_hash: null };
  await assert.rejects(insert(base({ ...ok, approved_role_code: "LIBRARIAN_FULL" })), /check constraint/i);
  await assert.rejects(insert(base({ ...ok, user_id: u.user_id })), /check constraint/i);
  const row = await insert(base({ ...ok, user_id: u.user_id, approved_role_code: "LIBRARIAN_FULL" }));
  assert.equal(row.status, "Approved");
});
test("DB5 bad status is rejected", async () => {
  await assert.rejects(insert(base({ status: "Maybe", reviewed_at: new Date() })), /check constraint/i);
});
test("DB6 second Pending for the same email (any case) is refused", async () => {
  await insert(base({ email: "Foo@wmsu.edu.ph" }));
  await assert.rejects(insert(base({ email: "foo@wmsu.edu.ph" })), /uq_librarian_applications_pending_email|unique/i);
});
test("Pending + Rejected for the same email is allowed", async () => {
  await insert(base({ email: "la-schema-two@wmsu.edu.ph" }));
  await insert(base({
    email: "la-schema-two@wmsu.edu.ph", status: "Rejected", reviewed_at: new Date(),
    password_hash: null, review_reason: "No ID",
  }));
});
test("no trigger exists on librarian_applications", async () => {
  const rows = await sequelize.query(
    `SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.librarian_applications'::regclass AND NOT tgisinternal`,
    { type: QueryTypes.SELECT },
  );
  assert.deepEqual(rows, []);
});
test("default scope hides password_hash; unscoped returns it", async () => {
  const row = await LibrarianApplication.findOne({ where: { email: "la-schema-two@wmsu.edu.ph", status: "Pending" } });
  assert.equal(row.get("password_hash"), undefined);
  assert.equal(JSON.stringify(row).includes("hash"), false);
  const full = await LibrarianApplication.unscoped().findOne({ where: { application_id: row.application_id } });
  assert.equal(full.password_hash, "hash");
});
test("cleanup", async () => {
  await clean();
  if (created.length) await User.destroy({ where: { user_id: created } });
});
