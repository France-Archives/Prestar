import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryTypes } from "sequelize";
import { sequelize, User, LibrarianApplication } from "../models/index.js";

const created = [];
const mkUser = async () => {
  const u = await User.create({
    email: `la-schema-${Date.now()}-${created.length}@wmsu.edu.ph`,
    password_hash: "x", role: "Student", first_name: "A", last_name: "B",
  });
  created.push(u.user_id);
  return u;
};
const approved = (reviewer, over = {}) => ({
  status: "Approved", reviewed_by: reviewer.user_id, reviewed_at: new Date(),
  approved_role_code: "LIBRARIAN_FULL", employee_number: "LIB-X", ...over,
});
const rejected = (reviewer, over = {}) => ({
  status: "Rejected", reviewed_by: reviewer.user_id, reviewed_at: new Date(), review_reason: "No", ...over,
});

test("DB1 Pending with review fields set is rejected", async () => {
  const [u, r] = [await mkUser(), await mkUser()];
  for (const extra of [{ reviewed_at: new Date() }, { reviewed_by: r.user_id }, { review_reason: "x" }, { employee_number: "E" }, { approved_role_code: "LIBRARIAN_FULL" }]) {
    await assert.rejects(LibrarianApplication.create({ user_id: u.user_id, ...extra }), /check constraint/i);
  }
});
test("DB2 Approved needs reviewer, time, role code and employee number", async () => {
  const [u, r] = [await mkUser(), await mkUser()];
  for (const missing of ["reviewed_by", "reviewed_at", "approved_role_code", "employee_number"]) {
    await assert.rejects(LibrarianApplication.create({ user_id: u.user_id, ...approved(r), [missing]: null }), /check constraint/i);
  }
  assert.equal((await LibrarianApplication.create({ user_id: u.user_id, ...approved(r) })).status, "Approved");
});
test("DB3 Rejected needs reviewer, time and a non-blank reason", async () => {
  const [u, r] = [await mkUser(), await mkUser()];
  for (const over of [{ review_reason: null }, { review_reason: "   " }, { reviewed_by: null }, { reviewed_at: null }]) {
    await assert.rejects(LibrarianApplication.create({ user_id: u.user_id, ...rejected(r, over) }), /check constraint/i);
  }
});
test("DB4 bad status and bad role code are rejected", async () => {
  const [u, r] = [await mkUser(), await mkUser()];
  await assert.rejects(LibrarianApplication.create({ user_id: u.user_id, status: "Maybe" }), /check constraint/i);
  await assert.rejects(LibrarianApplication.create({ user_id: u.user_id, ...approved(r, { approved_role_code: "ADMIN" }) }), /check constraint/i);
});
test("DB5 one Pending per user; a finished one does not block a new one", async () => {
  const [u, r] = [await mkUser(), await mkUser()];
  await LibrarianApplication.create({ user_id: u.user_id });
  await assert.rejects(LibrarianApplication.create({ user_id: u.user_id }), /uq_librarian_applications_pending_user|unique/i);
  await LibrarianApplication.create({ user_id: r.user_id, ...rejected(u) });
  await LibrarianApplication.create({ user_id: r.user_id });
});
test("DB6 note is limited to 500 characters; user_id is required", async () => {
  const u = await mkUser();
  await assert.rejects(LibrarianApplication.create({ user_id: u.user_id, note: "x".repeat(501) }), /too long|value too long/i);
  await assert.rejects(LibrarianApplication.create({ note: "x" }), /notNull|null/i);
});
test("deleting the user deletes their applications", async () => {
  const u = await mkUser();
  await LibrarianApplication.create({ user_id: u.user_id });
  await User.destroy({ where: { user_id: u.user_id } });
  assert.equal(await LibrarianApplication.count({ where: { user_id: u.user_id } }), 0);
});
test("no trigger exists on librarian_applications", async () => {
  const rows = await sequelize.query(
    `SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.librarian_applications'::regclass AND NOT tgisinternal`,
    { type: QueryTypes.SELECT },
  );
  assert.deepEqual(rows, []);
});
// The shared preload closes the pool in its own after() hook, so cleanup runs as the last test instead.
test("cleanup", async () => {
  await sequelize.query("DELETE FROM librarian_applications WHERE user_id IN (:ids)", { replacements: { ids: created } });
  await User.destroy({ where: { user_id: created } });
});
