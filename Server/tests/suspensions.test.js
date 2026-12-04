// Server/tests/suspensions.test.js
// Admin suspensions: create / list / lift over HTTP (USER_MANAGE), automatic lift after the end date,
// and the block on borrowing, reserving and renewing while suspended.
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import {
  AuditLog,
  Author,
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Category,
  Notification,
  Renewal,
  Reservation,
  Student,
  StudentVerification,
  Suspension,
  User,
} from "../models/index.js";
import { createBorrowRequest } from "../services/borrowFlowService.js";
import { createReservation } from "../services/reservationService.js";
import { createRenewal } from "../services/renewalService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { listSuspensions } from "../services/suspensionService.js";
import { suspensionMessage } from "../services/borrowEligibilityService.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";

const stamp = Date.now();
const day = (offset) => addDays(todayInLibraryTz(), offset);

async function fetchLogin(email, password) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    return res.status;
  } finally {
    server.close();
  }
}

async function call(method, url, token, body) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } finally {
    server.close();
  }
}

describe("Student suspensions", () => {
  let admin;
  let librarian;
  let adminToken;
  let category;
  let author;
  let term;
  const users = [];
  const books = [];
  let seq = 0;

  async function makeStudent() {
    seq += 1;
    const user = await User.create({
      email: `susp_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active",
      first_name: "Susp", last_name: `Student ${seq}`, email_verified: true,
    });
    users.push(user);
    await Student.create({
      user_id: user.user_id, student_number: `SU-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 2,
    });
    await StudentVerification.create({
      user_id: user.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
      reviewed_by: admin.user_id, reviewed_at: new Date(), valid_from: day(-1), valid_until: term.end_date,
    });
    return user;
  }

  async function makeBook(copies = 1) {
    seq += 1;
    const book = await Book.create({
      title: `Suspension Book ${stamp}-${seq}`, isbn: `SUS-${stamp}-${seq}`,
      category_id: category.category_id, author_id: author.author_id, status: "Active",
    });
    books.push(book);
    for (let i = 0; i < copies; i += 1) {
      await BookCopy.create({ book_id: book.book_id, accession_no: `SUS-${stamp}-${seq}-${i}`, status: "Available", condition_status: "Good" });
    }
    return book;
  }

  before(async () => {
    term = await getOrCreateTermForDate(new Date());
    admin = await User.create({
      email: `susp_admin_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Admin", status: "Active",
      first_name: "Susp", last_name: "Admin", email_verified: true,
    });
    librarian = await User.create({
      email: `susp_lib_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Librarian", status: "Active",
      first_name: "Susp", last_name: "Librarian", email_verified: true,
    });
    adminToken = generateToken(admin);
    category = await Category.create({ category_name: `Suspension ${stamp}` });
    author = await Author.create({ first_name: "Susp", last_name: `Author ${stamp}` });
  });

  after(async () => {
    const userIds = users.map((u) => u.user_id);
    const bookIds = books.map((b) => b.book_id);
    const loans = await BorrowedBook.findAll({ where: { book_id: { [Op.in]: bookIds } }, attributes: ["borrow_id"] });
    await Renewal.destroy({ where: { borrow_id: { [Op.in]: loans.map((l) => l.borrow_id) } } });
    await Reservation.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BorrowedBook.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Suspension.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await User.destroy({ where: { user_id: { [Op.in]: [...userIds, admin.user_id, librarian.user_id] } } });
    await author.destroy();
    await category.destroy();
  });

  it("admin suspends with a reason and optional end date, lists it, and lifts it; the student is notified and both are audited", async () => {
    const student = await makeStudent();
    const base = `/api/admin/users/${student.user_id}/suspensions`;

    assert.equal((await call("POST", base, adminToken, { reason: " " })).status, 422);
    assert.equal((await call("POST", base, adminToken, { reason: "Late", endDate: day(-1) })).status, 422);
    assert.equal((await call("POST", `/api/admin/users/${admin.user_id}/suspensions`, adminToken, { reason: "x" })).status, 404);

    const created = await call("POST", base, adminToken, { reason: "Repeated late returns", endDate: day(10) });
    assert.equal(created.status, 201);
    assert.equal(created.json.data.status, "ACTIVE");
    assert.equal(created.json.data.endDate, day(10));
    assert.equal((await call("POST", base, adminToken, { reason: "Again" })).status, 409);

    const listed = await call("GET", base, adminToken);
    assert.deepEqual(listed.json.data.map((s) => s.id), [created.json.data.id]);
    const active = await call("GET", "/api/admin/suspensions", adminToken);
    assert.ok(active.json.data.some((s) => s.id === created.json.data.id));

    const suspendNotice = await Notification.findOne({ where: { user_id: student.user_id, type: "ACCOUNT_SUSPENDED" } });
    assert.match(suspendNotice.message, /Repeated late returns/);

    const lifted = await call("POST", `/api/admin/suspensions/${created.json.data.id}/lift`, adminToken, { remarks: "Talked to student" });
    assert.equal(lifted.status, 200);
    assert.equal(lifted.json.data.status, "LIFTED");
    assert.equal(lifted.json.data.liftedBy, String(admin.user_id));
    assert.equal((await call("POST", `/api/admin/suspensions/${created.json.data.id}/lift`, adminToken)).status, 409);
    assert.ok(await Notification.findOne({ where: { user_id: student.user_id, type: "ACCOUNT_REACTIVATED" } }));

    const audits = await AuditLog.findAll({ where: { entity_table: "suspensions", entity_id: created.json.data.id } });
    const actions = audits.map((a) => a.action);
    assert.ok(actions.includes("SUSPENSION_CREATED") && actions.includes("SUSPENSION_LIFTED"), actions.join());
  });

  it("only users with USER_MANAGE can manage suspensions", async () => {
    const student = await makeStudent();
    const res = await call("POST", `/api/admin/users/${student.user_id}/suspensions`, generateToken(librarian), { reason: "x" });
    assert.equal(res.status, 403);
    assert.equal((await call("GET", "/api/admin/suspensions", generateToken(student))).status, 403);
  });

  it("a suspended student cannot borrow, reserve or renew; after lifting they can borrow again", async () => {
    const student = await makeStudent();
    const outOfStock = await makeBook(0);
    // An existing loan to try to renew
    const loanBook = await makeBook(0);
    const copy = await BookCopy.create({ book_id: loanBook.book_id, accession_no: `SUS-${stamp}-loan`, status: "Borrowed", condition_status: "Good" });
    const request = await BorrowRequest.create({ user_id: student.user_id, book_id: loanBook.book_id, status: "Fulfilled", requested_days: 7 });
    const loan = await BorrowedBook.create({
      request_id: request.request_id, book_id: loanBook.book_id, copy_id: copy.copy_id, status: "Borrowed",
      borrow_date: new Date(), due_date: day(5), issued_by: admin.user_id,
    });

    const created = await call("POST", `/api/admin/users/${student.user_id}/suspensions`, adminToken, { reason: "Damaged books" });
    assert.equal(created.status, 201);

    const suspended = (err) => err.code === "ACTIVE_SUSPENSION" && err.status === 403
      && err.message.endsWith("Your account is suspended until the library lifts it: Damaged books.");
    await assert.rejects(createBorrowRequest(student.user_id, (await makeBook()).book_id), suspended);
    await assert.rejects(createReservation({ userId: student.user_id, bookId: outOfStock.book_id }), suspended);
    await assert.rejects(createRenewal({ loanId: loan.borrow_id, userId: student.user_id }), suspended);

    await call("POST", `/api/admin/suspensions/${created.json.data.id}/lift`, adminToken);
    assert.equal((await createBorrowRequest(student.user_id, (await makeBook()).book_id)).status, "Approved");
  });

  it("a suspended student still signs in and sees the suspension on the dashboard and session; refusals give the end date and reason", async () => {
    const student = await makeStudent();
    const token = generateToken(student);
    const free = await call("GET", "/api/me/dashboard", token);
    assert.equal(free.status, 200);
    assert.equal(free.json.data.suspension, null);
    assert.equal(free.json.data.accountStatus, "ACTIVE");

    await Suspension.create({
      user_id: student.user_id, reason_type: "Manual", reason_details: "Lost a reference book", suspended_by: admin.user_id,
      start_date: day(0), end_date: day(40), status: "Active",
    });
    const expected = { reason: "Lost a reference book", startDate: day(0), endDate: day(40) };
    const until = new Date(`${day(40)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    const dashboard = await call("GET", "/api/me/dashboard", token);
    assert.equal(dashboard.status, 200);
    assert.deepEqual(dashboard.json.data.suspension, expected);
    const me = await call("GET", "/api/auth/me", token);
    assert.deepEqual(me.json.user.suspension, expected);

    await assert.rejects(
      createBorrowRequest(student.user_id, (await makeBook()).book_id),
      (err) => err.code === "ACTIVE_SUSPENSION"
        && err.message === `Borrow request rejected: Your account is suspended until ${until}: Lost a reference book.`,
    );
  });

  it("a deactivated student still signs in, sees DISABLED, and is told to contact the library; a deactivated librarian cannot", async () => {
    const student = await makeStudent();
    await student.update({ status: "Inactive", password_hash: await bcrypt.hash("Passw0rd!x", 4) });
    const login = await fetchLogin(student.email, "Passw0rd!x");
    assert.equal(login, 200);

    const token = generateToken(student);
    const dashboard = await call("GET", "/api/me/dashboard", token);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.json.data.accountStatus, "DISABLED");
    assert.equal(dashboard.json.data.suspension, null);
    assert.equal((await call("GET", "/api/auth/me", token)).json.user.accountStatus, "DISABLED");

    const deactivated = (err) => err.code === "USER_NOT_ACTIVE" && err.message.endsWith("Your account is deactivated. Contact the library.");
    await assert.rejects(createBorrowRequest(student.user_id, (await makeBook()).book_id), deactivated);
    await assert.rejects(createReservation({ userId: student.user_id, bookId: (await makeBook(0)).book_id }), deactivated);

    await librarian.update({ status: "Inactive" });
    try {
      assert.equal((await call("GET", "/api/auth/me", generateToken(librarian))).status, 401);
    } finally {
      await librarian.update({ status: "Active" });
    }
  });

  it("the refusal message names the end date (or the library lifting it) and the reason", () => {
    assert.equal(suspensionMessage({ end_date: "2027-01-15", reason_details: "Damaged a book." }),
      "Your account is suspended until Jan 15, 2027: Damaged a book.");
    assert.equal(suspensionMessage({ end_date: null, reason_details: "Unpaid fees" }),
      "Your account is suspended until the library lifts it: Unpaid fees.");
  });

  it("a suspension whose end date passed expires automatically and the student is told", async () => {
    const student = await makeStudent();
    const row = await Suspension.create({
      user_id: student.user_id, reason_type: "Manual", reason_details: "Old", suspended_by: admin.user_id,
      start_date: day(-10), end_date: day(-1), status: "Active",
    });
    const [listed] = await listSuspensions({ userId: student.user_id });
    assert.equal(listed.status, "EXPIRED");
    assert.equal((await Suspension.findByPk(row.suspension_id)).status, "Expired");
    assert.ok(await Notification.findOne({ where: { user_id: student.user_id, type: "ACCOUNT_REACTIVATED" } }));
    // The student can be suspended again
    const again = await call("POST", `/api/admin/users/${student.user_id}/suspensions`, adminToken, { reason: "New issue" });
    assert.equal(again.status, 201);
  });
});
