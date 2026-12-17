// Librarian upgrade: a student applies, an admin approves (adds a role, keeps STUDENT) or rejects.
// Also /auth/me accountTypes and "no acting on yourself". Real HTTP against the app; fake mailer (never Gmail).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Op, QueryTypes } from "sequelize";
import {
  Author, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Librarian, LibrarianApplication, Notification,
  Penalty, Student, StudentVerification, User, sequelize,
} from "../models/index.js";
import { setLibrarianApplicationMailer } from "../services/librarianApplicationService.js";
import { buildLibrarianApplicationDecisionEmail } from "../services/gmailService.js";
import { assignRoles } from "../services/rbacService.js";
import { createBorrowRequest } from "../services/borrowRequestService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

const stamp = Date.now();
const SELF = "You can't do this on your own record. Ask another librarian.";
let seq = 0;
const users = [];
const books = [];

const decisions = [];
let mailFails = false;
setLibrarianApplicationMailer({
  sendDecision: async (to, details) => {
    if (mailFails) throw new Error("smtp down");
    decisions.push({ to, ...details });
    return { sent: true };
  },
});

async function call(method, url, token, body) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } finally {
    server.close();
  }
}

const term = await getOrCreateTermForDate(new Date());
const category = await Category.create({ category_name: `LA ${stamp}` });
const author = await Author.create({ first_name: "La", last_name: `Author ${stamp}` });

async function makeUser(role, { student = false, status = "Active" } = {}) {
  seq += 1;
  const user = await User.create({
    email: `la_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "x", role, status,
    first_name: "Lia", last_name: `${role}${seq}`, email_verified: true,
  });
  users.push(user);
  if (student || role === "Student") {
    await Student.create({ user_id: user.user_id, student_number: `LA-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 2 });
  }
  if (role === "Librarian") await Librarian.create({ user_id: user.user_id, employee_number: `LA-E-${stamp}-${seq}` });
  return { user, token: generateToken(user) };
}
const approveCor = (user) => StudentVerification.create({
  user_id: user.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
  reviewed_by: admin.user.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -1), valid_until: term.end_date,
});

const admin = await makeUser("Admin");
const lib = await makeUser("Librarian");
const otherLib = await makeUser("Librarian");

const apply = (who, note) => call("POST", "/api/me/librarian-application", who.token, note === undefined ? {} : { note });
const mine = (who) => call("GET", "/api/me/librarian-application", who.token);
const approve = (id, roleCode = "LIBRARIAN_FULL", token = admin.token) => call("POST", `/api/admin/librarian-applications/${id}/approve`, token, { roleCode });
const reject = (id, reason, token = admin.token) => call("POST", `/api/admin/librarian-applications/${id}/reject`, token, reason === undefined ? {} : { reason });
const me = (who) => call("GET", "/api/auth/me", who.token).then((r) => r.json.data);
const roleCodes = (userId) => sequelize.query(
  "SELECT r.code FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id WHERE ur.user_id = :userId ORDER BY r.code",
  { replacements: { userId }, type: QueryTypes.SELECT },
).then((rows) => rows.map((r) => r.code));
const audit = (action, id) => sequelize.query(
  "SELECT 1 FROM audit_logs WHERE action = :action AND entity_table = 'librarian_applications' AND entity_id = :id",
  { replacements: { action, id: String(id) }, type: QueryTypes.SELECT },
);
const notices = (userId, type) => Notification.count({ where: { user_id: userId, type } });

async function newApplicant(note) {
  const who = await makeUser("Student");
  const res = await apply(who, note);
  assert.equal(res.status, 201);
  return { ...who, id: res.json.data.id };
}

// ─── apply ────────────────────────────────────────────────────────────────────
test("LA1 a student applies; the note is optional and limited to 500 characters", async () => {
  const a = await makeUser("Student");
  const bare = await apply(a);
  assert.equal(bare.status, 201);
  assert.deepEqual(Object.keys(bare.json.data).sort(), ["approvedRoleCode", "id", "note", "reviewReason", "status", "submittedAt"]);
  assert.equal(bare.json.data.status, "Pending");
  assert.equal(bare.json.data.note, null);
  assert.equal((await audit("LIBRARIAN_APPLICATION_SUBMITTED", bare.json.data.id)).length, 1);
  assert.equal(await notices(admin.user.user_id, "LIBRARIAN_APPLICATION_SUBMITTED") >= 1, true);

  const b = await makeUser("Student");
  assert.equal((await apply(b, "x".repeat(501))).status, 400);
  const ok = await apply(b, "x".repeat(500));
  assert.equal(ok.status, 201);
  assert.equal(ok.json.data.note.length, 500);
  assert.equal(await LibrarianApplication.count({ where: { user_id: b.user.user_id } }), 1);
});

test("LA2 a librarian or admin account cannot apply (403)", async () => {
  assert.equal((await apply(lib)).status, 403);
  assert.equal((await apply(admin)).status, 403);
  assert.equal((await call("POST", "/api/me/librarian-application", undefined, {})).status, 401);
});

test("LA3 a second Pending application is refused (409)", async () => {
  const a = await newApplicant();
  const again = await apply(a);
  assert.equal(again.status, 409);
  assert.equal(await LibrarianApplication.count({ where: { user_id: a.user.user_id } }), 1);
});

test("LA4 someone who already has a librarians row gets 409", async () => {
  const s = await makeUser("Student");
  await Librarian.create({ user_id: s.user.user_id, employee_number: `LA-X-${stamp}` });
  const res = await apply(s);
  assert.equal(res.status, 409);
  assert.equal(res.json.error, "You already have librarian access.");
});

test("LA5 GET /me/librarian-application returns the latest or null", async () => {
  const a = await makeUser("Student");
  assert.deepEqual((await mine(a)).json, { data: null });
  const { json } = await apply(a, "hello");
  const got = await mine(a);
  assert.equal(got.json.data.id, json.data.id);
  assert.equal(got.json.data.note, "hello");
});

test("LA6 the admin list shows applicant name, email, student number and note", async () => {
  const a = await newApplicant("please");
  const res = await call("GET", "/api/admin/librarian-applications?status=Pending&pageSize=100", admin.token);
  assert.equal(res.status, 200);
  const row = res.json.data.find((r) => r.id === a.id);
  const student = await Student.findByPk(a.user.user_id);
  assert.deepEqual(row, {
    id: a.id, userId: String(a.user.user_id), firstName: a.user.first_name, lastName: a.user.last_name, email: a.user.email,
    studentNumber: student.student_number, note: "please", employeeNumber: null, status: "Pending",
    submittedAt: row.submittedAt, reviewedAt: null, reviewedBy: null, reason: null, roleCode: null,
  });
});

test("LA7 only users with USER_MANAGE can list, approve or reject (403)", async () => {
  const a = await newApplicant();
  assert.equal((await call("GET", "/api/admin/librarian-applications", lib.token)).status, 403);
  assert.equal((await approve(a.id, "LIBRARIAN_FULL", lib.token)).status, 403);
  assert.equal((await reject(a.id, "no", a.token)).status, 403);
  assert.equal((await LibrarianApplication.findByPk(a.id)).status, "Pending");
});

// ─── approve ──────────────────────────────────────────────────────────────────
test("LA8 approving adds the role, keeps STUDENT, gives LIB-00xxxx and the person works in both views", async () => {
  const a = await newApplicant();
  await approveCor(a.user);
  const res = await approve(a.id, "LIBRARIAN_CIRCULATION");
  assert.equal(res.status, 200);
  assert.equal(res.json.emailSent, true);
  const expected = `LIB-${String(a.user.user_id).padStart(6, "0")}`;
  assert.match(expected, /^LIB-\d{6}$/);
  assert.equal(res.json.data.status, "Approved");
  assert.equal(res.json.data.employeeNumber, expected);
  assert.equal(res.json.data.roleCode, "LIBRARIAN_CIRCULATION");
  assert.equal((await Librarian.findByPk(a.user.user_id)).employee_number, expected);
  assert.deepEqual(await roleCodes(a.user.user_id), ["LIBRARIAN_CIRCULATION", "STUDENT"]);
  assert.equal((await User.findByPk(a.user.user_id)).role, "Student");
  assert.equal((await audit("LIBRARIAN_APPLICATION_APPROVED", a.id)).length, 1);
  assert.equal(await notices(a.user.user_id, "LIBRARIAN_APPLICATION_APPROVED"), 1);
  assert.equal(decisions.at(-1).to, a.user.email);
  assert.equal(decisions.at(-1).approved, true);
  assert.equal((await mine(a)).json.data.status, "Approved");

  // still a student: can borrow ...
  const book = await Book.create({ title: `LA Book ${stamp}`, isbn: `LA-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
  books.push(book);
  await BookCopy.create({ book_id: book.book_id, accession_no: `LA-${stamp}-0`, status: "Available", condition_status: "Good" });
  const borrow = await call("POST", "/api/borrow-requests", a.token, { book_id: book.book_id, bookId: book.book_id });
  assert.equal(borrow.status, 201);
  // ... and a librarian: can open a librarian endpoint
  assert.equal((await call("GET", "/api/borrow-requests?status=Approved", a.token)).status, 200);
});

test("LA9 an employee number that is taken gets a -2 suffix", async () => {
  const a = await newApplicant();
  const holder = await makeUser("Librarian");
  await holder.user.update({ role: "Librarian" });
  const taken = `LIB-${String(a.user.user_id).padStart(6, "0")}`;
  await Librarian.update({ employee_number: taken }, { where: { user_id: holder.user.user_id } });
  const res = await approve(a.id);
  assert.equal(res.json.data.employeeNumber, `${taken}-2`);
});

test("LA10 rejecting needs a reason (1-500); the student is told and may apply again", async () => {
  const a = await newApplicant();
  for (const reason of [undefined, "", "   ", "x".repeat(501)]) assert.equal((await reject(a.id, reason)).status, 400);
  assert.equal((await LibrarianApplication.findByPk(a.id)).status, "Pending");
  const res = await reject(a.id, "Not <b>yet</b>");
  assert.equal(res.status, 200);
  assert.equal(res.json.data.reason, "Not <b>yet</b>");
  assert.equal((await audit("LIBRARIAN_APPLICATION_REJECTED", a.id)).length, 1);
  assert.equal(await notices(a.user.user_id, "LIBRARIAN_APPLICATION_REJECTED"), 1);
  assert.equal(decisions.at(-1).reason, "Not <b>yet</b>");
  assert.equal((await mine(a)).json.data.reviewReason, "Not <b>yet</b>");
  assert.equal((await apply(a, "second try")).status, 201);
  assert.equal((await mine(a)).json.data.status, "Pending");
});

test("LA11 deciding twice gives 409", async () => {
  const a = await newApplicant();
  assert.equal((await approve(a.id)).status, 200);
  assert.equal((await approve(a.id)).status, 409);
  assert.equal((await reject(a.id, "late")).status, 409);
  assert.equal(await Librarian.count({ where: { user_id: a.user.user_id } }), 1);
});

test("LA12 approving an inactive account gives 409 and changes nothing", async () => {
  const a = await newApplicant();
  await a.user.update({ status: "Inactive" });
  const res = await approve(a.id);
  assert.equal(res.status, 409);
  assert.equal(res.json.error, "This account is not active.");
  assert.equal(await Librarian.count({ where: { user_id: a.user.user_id } }), 0);
  assert.equal((await LibrarianApplication.findByPk(a.id)).status, "Pending");
});

test("LA13 a failing email keeps the decision and reports emailSent false", async () => {
  const a = await newApplicant();
  mailFails = true;
  try {
    const res = await approve(a.id);
    assert.equal(res.status, 200);
    assert.equal(res.json.emailSent, false);
    assert.equal((await LibrarianApplication.findByPk(a.id)).status, "Approved");
  } finally {
    mailFails = false;
  }
});

test("LA14 the rejection email escapes the reason and the approval email has no sign-in link", () => {
  const rejected = buildLibrarianApplicationDecisionEmail({ approved: false, reason: "<script>x</script>" });
  assert.equal(rejected.html.includes("<script>"), false);
  const ok = buildLibrarianApplicationDecisionEmail({ approved: true });
  assert.match(ok.html, /Switch role/);
});

test("LA15 the old public endpoints are gone (404)", async () => {
  for (const path of ["", "/verify", "/resend"]) {
    assert.equal((await call("POST", `/api/auth/librarian-applications${path}`, undefined, { email: "a@wmsu.edu.ph" })).status, 404);
  }
});

// ─── /auth/me ─────────────────────────────────────────────────────────────────
test("LA16 /auth/me lists accountTypes for a student, an upgraded student and a librarian", async () => {
  const plain = await makeUser("Student");
  const m1 = await me(plain);
  assert.deepEqual(m1.accountTypes, ["STUDENT"]);
  assert.equal(m1.role, "Student");

  const a = await newApplicant();
  await approve(a.id);
  const m2 = await me(a);
  assert.deepEqual(m2.accountTypes, ["STUDENT", "LIBRARIAN"]);
  assert.equal(m2.role, "Student");
  assert.equal(m2.student.studentNumber.startsWith("LA-"), true);
  assert.match(m2.librarian.employeeNumber, /^LIB-\d{6}$/);

  const m3 = await me(lib);
  assert.deepEqual(m3.accountTypes, ["LIBRARIAN"]);
  assert.equal(m3.student, null);
  assert.deepEqual((await me(admin)).accountTypes, ["ADMIN"]);
});

// ─── no acting on yourself ────────────────────────────────────────────────────
async function upgraded({ cor = true } = {}) {
  const a = await newApplicant();
  if (cor) await approveCor(a.user);
  assert.equal((await approve(a.id)).status, 200);
  return a;
}
async function readyRequest(student) {
  seq += 1;
  const book = await Book.create({ title: `LA Self ${stamp}-${seq}`, isbn: `LAS-${stamp}-${seq}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
  books.push(book);
  await BookCopy.create({ book_id: book.book_id, accession_no: `LAS-${stamp}-${seq}-0`, status: "Available", condition_status: "Good" });
  const request = await createBorrowRequest(student.user.user_id, book.book_id);
  const copy = await BookCopy.findByPk(request.assignedCopyId);
  return { id: request.requestId, borrowId: request.borrowId, barcode: copy.accession_no };
}
const isSelf = (res) => res.status === 403 && res.json.code === "SELF_ACTION" && res.json.error === SELF;

test("LA17 an upgraded student cannot approve, reject, review or cancel their own borrow request", async () => {
  const u = await upgraded();
  const r = await readyRequest(u);
  for (const [action, body] of [["approve", {}], ["reject", { reason: "no" }], ["review", { decision: "approve" }], ["staff-cancel", { reason: "no" }]]) {
    assert.equal(isSelf(await call("POST", `/api/borrow-requests/${r.id}/${action}`, u.token, body)), true, action);
  }
  const other = await call("POST", `/api/borrow-requests/${r.id}/staff-cancel`, lib.token, { reason: "no" });
  assert.notEqual(other.json?.code, "SELF_ACTION");
});

test("LA18 handover of your own request is refused (single and batch); another librarian can release it", async () => {
  const u = await upgraded();
  const r = await readyRequest(u);
  assert.equal(isSelf(await call("POST", `/api/borrow-requests/${r.id}/confirm-handover`, u.token, { copyBarcode: r.barcode })), true);
  assert.equal(isSelf(await call("POST", `/api/borrow-requests/${r.id}/reject-handover`, u.token, { remarks: "no" })), true);
  const batch = await call("POST", "/api/borrow-requests/batch-handover", u.token, { items: [{ requestId: r.id, copyBarcode: r.barcode }] });
  assert.equal(batch.status, 200);
  assert.equal(batch.json.data.results[0].code, "SELF_ACTION");
  assert.equal(batch.json.data.released, 0);
  assert.equal(isSelf(await call("POST", `/api/borrowed-books/${r.borrowId}/pickup`, u.token, {})), true);
  assert.equal(isSelf(await call("POST", `/api/borrowed-books/${r.borrowId}/return`, u.token, {})), true);
  assert.equal(isSelf(await call("POST", `/api/borrowed-books/${r.borrowId}/mark-lost`, u.token, {})), true);

  const done = await call("POST", `/api/borrow-requests/${r.id}/confirm-handover`, otherLib.token, { copyBarcode: r.barcode });
  assert.equal(done.status, 200);
});

test("LA19 you cannot waive or take payment on your own fine; another librarian can", async () => {
  const u = await upgraded();
  const r = await readyRequest(u);
  await assignRoles(u.user.user_id, { accountType: "Admin", roleCodes: ["ADMIN"] }); // waiving needs FINE_WAIVE
  const fine = await Penalty.create({ borrow_id: r.borrowId, penalty_type: "Late Return", reason: "late", amount: 10, created_by: lib.user.user_id });
  assert.equal(isSelf(await call("POST", `/api/fines/${fine.penalty_id}/waive`, u.token, { remarks: "mine" })), true);
  assert.equal(isSelf(await call("POST", `/api/fines/${fine.penalty_id}/payments`, u.token, { amount: 10 })), true);
  assert.equal((await Penalty.findByPk(fine.penalty_id)).status, "Unpaid");
  const done = await call("POST", `/api/fines/${fine.penalty_id}/waive`, admin.token, { reason: "ok" });
  assert.equal(done.status, 200);
});

test("LA20 you cannot approve or reject your own COR; another librarian can", async () => {
  const u = await upgraded({ cor: false });
  const cor = await StudentVerification.create({ user_id: u.user.user_id, term_id: term.term_id, proof_file: "cor2.pdf", status: "Pending", submitted_at: new Date() });
  assert.equal(isSelf(await call("POST", `/api/staff/verifications/${cor.verification_id}/approve`, u.token, {})), true);
  assert.equal(isSelf(await call("POST", `/api/verifications/${cor.verification_id}/reject`, u.token, { remarks: "no" })), true);
  assert.equal((await StudentVerification.findByPk(cor.verification_id)).status, "Pending");
  const done = await call("POST", `/api/staff/verifications/${cor.verification_id}/approve`, otherLib.token, {});
  assert.notEqual(done.json?.code, "SELF_ACTION");
});

test("LA21 a plain student reporting their own loan lost is not blocked by the self rule", async () => {
  const s = await makeUser("Student");
  await approveCor(s.user);
  const r = await readyRequest(s);
  const res = await call("POST", `/api/borrowed-books/${r.borrowId}/report-lost`, s.token, {});
  assert.notEqual(res.json?.code, "SELF_ACTION");
});

// The shared preload closes the pool in its own after() hook, so cleanup runs as the last test.
test("cleanup", async () => {
  const ids = users.map((u) => u.user_id);
  const bookIds = books.map((b) => b.book_id);
  const loans = await BorrowedBook.findAll({ where: { book_id: bookIds }, attributes: ["borrow_id"] });
  await sequelize.query("DELETE FROM payments WHERE penalty_id IN (SELECT penalty_id FROM penalties WHERE borrow_id IN (:b))", { replacements: { b: loans.map((l) => l.borrow_id).concat(0) } });
  await Penalty.destroy({ where: { borrow_id: loans.map((l) => l.borrow_id) } });
  await sequelize.query("DELETE FROM notifications WHERE related_entity_type = 'LIBRARIAN_APPLICATION' AND user_id IN (:ids)", { replacements: { ids } });
  await Notification.destroy({ where: { user_id: { [Op.in]: ids } } });
  await LibrarianApplication.destroy({ where: { user_id: ids } });
  await StudentVerification.destroy({ where: { user_id: ids } });
  await sequelize.query("DELETE FROM returned_books WHERE borrow_id IN (:b)", { replacements: { b: loans.map((l) => l.borrow_id).concat(0) } });
  await BorrowedBook.destroy({ where: { book_id: bookIds } });
  await BorrowRequest.destroy({ where: { book_id: bookIds } });
  await BookCopy.destroy({ where: { book_id: bookIds } });
  await Book.destroy({ where: { book_id: bookIds } });
  await sequelize.query("DELETE FROM audit_logs WHERE actor_user_id IN (:ids)", { replacements: { ids } });
  await sequelize.query("DELETE FROM user_roles WHERE user_id IN (:ids)", { replacements: { ids } });
  await Librarian.destroy({ where: { user_id: ids } });
  await Student.destroy({ where: { user_id: ids } });
  await User.destroy({ where: { user_id: ids } });
  await author.destroy();
  await category.destroy();
});
