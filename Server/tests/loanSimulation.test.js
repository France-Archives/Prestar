// Server/tests/loanSimulation.test.js
// POST /api/borrowed-books/:id/simulate: admin-only demo tool behind the DEMO_TOOLS setting.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import { Author, AuditLog, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Notification, Student, StudentVerification, SystemSetting, User, sequelize } from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { EDITABLE_SETTINGS } from "../config/libraryRules.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import { listSettings } from "../services/settingsService.js";
import { returnBorrowedBook } from "../services/returnService.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

const stamp = Date.now();
const ORIG_DUE = "2026-12-24";
const ORIG_BORROW = new Date("2026-12-17T02:00:00Z");

describe("Loan simulation (demo tools)", () => {
  const users = [];
  let admin; let librarian; let student; let book; let copy; let author; let category; let term;
  const loanIds = [];
  let requestIds = [];

  const mkUser = async (role, tag) => {
    const user = await User.create({
      email: `sim_${tag}_${stamp}@wmsu.edu.ph`, password_hash: "x", role, status: "Active",
      first_name: tag, last_name: "Sim", email_verified: true,
    });
    users.push(user);
    return user;
  };

  async function post(id, body, user = admin) {
    const server = app.listen(0);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/borrowed-books/${id}/simulate`, {
        method: "POST", headers: { authorization: `Bearer ${generateToken(user)}`, "content-type": "application/json" }, body: JSON.stringify(body),
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    } finally {
      server.close();
    }
  }

  async function mkLoan(status = "Borrowed") {
    const n = loanIds.length;
    const c = await BookCopy.create({ book_id: book.book_id, accession_no: `SIM-${stamp}-${n}`, status: "Borrowed", condition_status: "Good" });
    const request = await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, status: "Fulfilled", requested_days: 7, request_date: new Date() });
    requestIds.push(request.request_id);
    const loan = await BorrowedBook.create({
      request_id: request.request_id, book_id: book.book_id, copy_id: c.copy_id, status,
      borrow_date: ORIG_BORROW, due_date: ORIG_DUE, issued_by: librarian.user_id,
    });
    loanIds.push(loan.borrow_id);
    return loan;
  }

  const reload = (loan) => BorrowedBook.findByPk(loan.borrow_id);
  const setSwitch = (v) => EDITABLE_SETTINGS.DEMO_TOOLS.set(v);

  before(async () => {
    admin = await mkUser("Admin", "admin");
    librarian = await mkUser("Librarian", "lib");
    student = await mkUser("Student", "stu");
    await Student.create({ user_id: student.user_id, student_number: `SIM-${stamp}`, college: "CCS", course: "BSCS", year_level: 2 });
    term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: student.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
      reviewed_by: admin.user_id, reviewed_at: new Date(), valid_from: "2020-01-01", valid_until: term.end_date,
    });
    category = await Category.create({ category_name: `Sim ${stamp}` });
    author = await Author.create({ first_name: "Sim", last_name: `Author ${stamp}` });
    book = await Book.create({ title: `Sim book ${stamp}`, isbn: `SIM-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    setSwitch(1);
  });

  after(async () => {
    setSwitch(0);
    const ids = users.map((u) => u.user_id);
    await Notification.destroy({ where: { user_id: student.user_id } });
    await AuditLog.destroy({ where: { action: "LOAN_SIMULATED", actor_user_id: admin.user_id } });
    await sequelize.query("DELETE FROM public.returned_books WHERE borrow_id IN (:ids)", { replacements: { ids: loanIds } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: loanIds } } });
    await BorrowRequest.destroy({ where: { request_id: { [Op.in]: requestIds } } });
    await BookCopy.destroy({ where: { book_id: book.book_id } });
    await book.destroy();
    await StudentVerification.destroy({ where: { user_id: student.user_id } });
    await Student.destroy({ where: { user_id: student.user_id } });
    await SystemSetting.destroy({ where: { key: "DEMO_TOOLS" } });
    await User.destroy({ where: { user_id: { [Op.in]: ids } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  it("the switch is off by default and listed with the other settings", async () => {
    setSwitch(0);
    const setting = (await listSettings()).find((s) => s.key === "DEMO_TOOLS");
    assert.equal(setting.value, 0);
    assert.deepEqual([setting.min, setting.max], [0, 1]);
    setSwitch(1);
  });

  it("DUE_TOMORROW sets tomorrow, returns the staff row, runs housekeeping (due-soon notice) and audits", async () => {
    const loan = await mkLoan();
    const res = await post(loan.borrow_id, { scenario: "DUE_TOMORROW" });
    const tomorrow = addDays(todayInLibraryTz(), 1);
    assert.equal(res.status, 200);
    assert.equal(res.json.data.dueAt, tomorrow);
    assert.equal(String(res.json.data.borrowId), String(loan.borrow_id));
    assert.equal(res.json.data.student.studentNumber, `SIM-${stamp}`);
    const row = await reload(loan);
    assert.equal(row.due_date, tomorrow);
    assert.equal(row.sim_original_due_date, ORIG_DUE);
    assert.ok(new Date(row.borrow_date) <= new Date(`${tomorrow}T00:00:00Z`));
    const notice = await Notification.findOne({ where: { user_id: student.user_id, type: "DUE_SOON", related_entity_id: String(loan.borrow_id) } });
    assert.ok(notice, "due-soon notice exists");
    const audit = await AuditLog.findOne({ where: { action: "LOAN_SIMULATED", entity_id: String(loan.borrow_id) } });
    assert.equal(String(audit.actor_user_id), String(admin.user_id));
    assert.equal(audit.old_values.due_date, ORIG_DUE);
    assert.equal(audit.new_values.due_date, tomorrow);
    assert.equal(audit.new_values.scenario, "DUE_TOMORROW");
  });

  it("OVERDUE_1 and OVERDUE_4 set the past due dates and keep borrow <= due", async () => {
    const loan = await mkLoan();
    for (const [scenario, offset] of [["OVERDUE_1", -1], ["OVERDUE_4", -4]]) {
      const res = await post(loan.borrow_id, { scenario });
      assert.equal(res.status, 200);
      const due = addDays(todayInLibraryTz(), offset);
      const row = await reload(loan);
      assert.equal(row.due_date, due);
      assert.ok(new Date(row.borrow_date) <= new Date(`${due}T23:59:59Z`));
      assert.equal(row.sim_original_due_date, ORIG_DUE, "originals saved once, not overwritten by the second simulation");
    }
  });

  it("OVERDUE_4 blocks the student under the grace rule, RESET lifts it", async () => {
    await BorrowedBook.update({ due_date: ORIG_DUE }, { where: { borrow_id: { [Op.in]: loanIds } } }); // earlier tests left overdue loans
    const loan = await mkLoan();
    await post(loan.borrow_id, { scenario: "OVERDUE_4" });
    const blocked = await checkBorrowEligibility(student.user_id);
    assert.ok(blocked.reasons.some((r) => r.code === "OVERDUE_GRACE_EXCEEDED"));
    await post(loan.borrow_id, { scenario: "RESET" });
    const ok = await checkBorrowEligibility(student.user_id);
    assert.ok(!ok.reasons.some((r) => r.code === "OVERDUE_GRACE_EXCEEDED"));
  });

  it("RESET restores both original dates exactly and clears the saved columns", async () => {
    const loan = await mkLoan();
    await post(loan.borrow_id, { scenario: "OVERDUE_4" });
    const res = await post(loan.borrow_id, { scenario: "RESET" });
    assert.equal(res.status, 200);
    const row = await reload(loan);
    assert.equal(row.due_date, ORIG_DUE);
    assert.equal(new Date(row.borrow_date).toISOString(), ORIG_BORROW.toISOString());
    assert.equal(row.sim_original_due_date, null);
    assert.equal(row.sim_original_borrow_date, null);
  });

  it("refuses RESET on a never-simulated loan (409), a bad scenario (400) and a returned loan (409)", async () => {
    const loan = await mkLoan();
    assert.equal((await post(loan.borrow_id, { scenario: "RESET" })).status, 409);
    assert.equal((await post(loan.borrow_id, { scenario: "NEXT_WEEK" })).status, 400);
    assert.equal((await post(loan.borrow_id, {})).status, 400);
    const returned = await mkLoan("Returned");
    assert.equal((await post(returned.borrow_id, { scenario: "OVERDUE_1" })).status, 409);
    assert.equal((await reload(loan)).due_date, ORIG_DUE);
  });

  it("returning a simulated loan clears its saved real dates", async () => {
    const loan = await mkLoan();
    assert.equal((await post(loan.borrow_id, { scenario: "OVERDUE_1" })).status, 200);
    assert.ok((await reload(loan)).sim_original_due_date, "real due date saved while simulated");
    await returnBorrowedBook({ borrowId: loan.borrow_id, staffId: admin.user_id });
    const after = await reload(loan);
    assert.equal(after.status, "Returned");
    assert.equal(after.sim_original_due_date, null);
    assert.equal(after.sim_original_borrow_date, null);
  });

  it("refuses librarians and students (403) without touching the loan", async () => {
    const loan = await mkLoan();
    assert.equal((await post(loan.borrow_id, { scenario: "OVERDUE_1" }, librarian)).status, 403);
    assert.equal((await post(loan.borrow_id, { scenario: "OVERDUE_1" }, student)).status, 403);
    assert.equal((await reload(loan)).due_date, ORIG_DUE);
  });

  it("refuses with DEMO_TOOLS_OFF when the switch is off", async () => {
    const loan = await mkLoan();
    setSwitch(0);
    try {
      const res = await post(loan.borrow_id, { scenario: "OVERDUE_1" });
      assert.equal(res.status, 403);
      assert.equal(res.json.code, "DEMO_TOOLS_OFF");
      assert.equal((await reload(loan)).due_date, ORIG_DUE);
    } finally {
      setSwitch(1);
    }
  });
});
