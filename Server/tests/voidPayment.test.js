// Server/tests/voidPayment.test.js
// An admin voids a payment recorded by mistake: the row stays (Voided, who/when/why), the fine is
// Unpaid again, the student is notified and blocked, and the paper receipt number can be reused.
import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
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
  Payment,
  Penalty,
  Student,
  StudentVerification,
  User,
} from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import { recordCashPayment, voidPayment } from "../services/penaltyPaymentService.js";
import { getAdminDashboardData } from "../services/adminDashboardService.js";
import generateToken from "../utils/generateToken.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import app from "../app.js";

async function request(method, url, token, body = null) {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  } finally {
    server.close();
  }
}

const stamp = Date.now();

describe("Void payment", () => {
  let admin, librarian, adminToken, librarianToken, author, category, book, borrow;
  const students = [];
  const borrows = [];
  let seq = 0;

  async function makeStudentWithLoan() {
    seq += 1;
    const user = await User.create({
      email: `void_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active",
      first_name: "Void", last_name: `Student ${seq}`, email_verified: true,
    });
    students.push(user);
    await Student.create({ user_id: user.user_id, student_number: `VP-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 1 });
    const term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: user.user_id, term_id: term.term_id, proof_file: "cor.png", status: "Approved",
      reviewed_by: librarian.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -10), valid_until: term.end_date,
    });
    const copy = await BookCopy.create({ book_id: book.book_id, accession_no: `VP-${stamp}-${seq}`, status: "Available", condition_status: "Good" });
    const req = await BorrowRequest.create({ user_id: user.user_id, book_id: book.book_id, requested_days: 7, status: "Fulfilled" });
    const loan = await BorrowedBook.create({
      request_id: req.request_id, book_id: book.book_id, copy_id: copy.copy_id, status: "Returned",
      borrow_date: new Date(Date.now() - 10 * 86400000), due_date: addDays(todayInLibraryTz(), -3), issued_by: librarian.user_id,
    });
    borrows.push(loan);
    return { user, loan };
  }

  const makePenalty = (loan, amount = 200) =>
    Penalty.create({ borrow_id: loan.borrow_id, penalty_type: "Damaged Book", amount, status: "Unpaid", reason: "Torn cover", created_by: librarian.user_id });

  const pay = (penalty, receiptNo) => recordCashPayment(penalty.penalty_id, { amount: Number(penalty.amount), receiptNo }, librarian.user_id);

  before(async () => {
    admin = await User.create({ email: `void_admin_${stamp}@prestar.edu`, password_hash: "x", role: "Admin", status: "Active", first_name: "Ada", last_name: "Admin", email_verified: true });
    librarian = await User.create({ email: `void_lib_${stamp}@prestar.edu`, password_hash: "x", role: "Librarian", status: "Active", first_name: "Lib", last_name: "Rarian", email_verified: true });
    adminToken = generateToken(admin);
    librarianToken = generateToken(librarian);
    author = await Author.create({ first_name: "Void", last_name: `Author ${stamp}` });
    category = await Category.create({ category_name: `Void ${stamp}` });
    book = await Book.create({ title: `Void Book ${stamp}`, isbn: `VP-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
  });

  after(async () => {
    const userIds = [...students.map((u) => u.user_id), admin.user_id, librarian.user_id];
    const borrowIds = borrows.map((b) => b.borrow_id);
    const penaltyIds = (await Penalty.findAll({ where: { borrow_id: { [Op.in]: borrowIds } } })).map((p) => p.penalty_id);
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Payment.destroy({ where: { penalty_id: { [Op.in]: penaltyIds } } });
    await Penalty.destroy({ where: { penalty_id: { [Op.in]: penaltyIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowRequest.destroy({ where: { book_id: book.book_id } });
    await BookCopy.destroy({ where: { book_id: book.book_id } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await book.destroy();
    await author.destroy();
    await category.destroy();
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
  });

  it("only an admin can void, with a reason; unknown payments are 404", async () => {
    const { loan } = await makeStudentWithLoan();
    borrow = loan;
    const penalty = await makePenalty(loan);
    const { payment } = await pay(penalty, `VOID-AUTH-${stamp}`);

    const asLibrarian = await request("POST", `/api/fines/payments/${payment.paymentId}/void`, librarianToken, { reason: "Wrong student" });
    assert.equal(asLibrarian.status, 403);
    const noReason = await request("POST", `/api/fines/payments/${payment.paymentId}/void`, adminToken, { reason: "  " });
    assert.equal(noReason.status, 422);
    const unknown = await request("POST", "/api/fines/payments/999999999/void", adminToken, { reason: "Typo" });
    assert.equal(unknown.status, 404);
    assert.equal((await Payment.findByPk(payment.paymentId)).payment_status, "Completed");
    assert.equal((await Penalty.findByPk(penalty.penalty_id)).status, "Paid");
  });

  it("voids a completed payment: the row stays Voided, the fine is Unpaid again and the student is told and blocked", async () => {
    const { user, loan } = await makeStudentWithLoan();
    const penalty = await makePenalty(loan, 150);
    const receiptNo = `VOID-MAIN-${stamp}`;
    const { payment } = await pay(penalty, receiptNo);
    assert.equal((await checkBorrowEligibility(user.user_id)).reasons.some((r) => r.code === "ACTIVE_PENALTY"), false);
    const unpaidBefore = (await getAdminDashboardData()).unpaidFineBalance;

    const res = await request("POST", `/api/fines/payments/${payment.paymentId}/void`, adminToken, { reason: "Recorded on the wrong student" });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.payment.paymentStatus, "Voided");
    assert.equal(res.json.payment.voidReason, "Recorded on the wrong student");
    assert.equal(res.json.fine.status, "Unpaid");

    const row = await Payment.findByPk(payment.paymentId);
    assert.equal(row.payment_status, "Voided");
    assert.equal(String(row.voided_by), String(admin.user_id));
    assert.ok(row.voided_at);
    assert.equal(row.void_reason, "Recorded on the wrong student");
    assert.equal((await Penalty.findByPk(penalty.penalty_id)).status, "Unpaid");

    // Blocked again
    assert.ok((await checkBorrowEligibility(user.user_id)).reasons.some((r) => r.code === "ACTIVE_PENALTY"));

    // Notified and audited
    const notice = await Notification.findOne({ where: { user_id: user.user_id, title: "Payment voided" } });
    assert.ok(notice);
    assert.match(notice.message, new RegExp(receiptNo));
    const audit = await AuditLog.findOne({ where: { action: "PAYMENT_VOIDED", entity_id: String(payment.paymentId) } });
    assert.ok(audit);
    assert.equal(String(audit.actor_user_id), String(admin.user_id));

    // History shows it Voided with the reason; the student's fine view no longer counts it as paid
    const history = await request("GET", `/api/fines/payments?search=${receiptNo}`, librarianToken);
    const listed = history.json.payments.find((p) => p.paymentId === String(payment.paymentId));
    assert.equal(listed.paymentStatus, "Voided");
    assert.equal(listed.voidReason, "Recorded on the wrong student");
    assert.equal(listed.voidedByName, "Ada Admin");
    const mine = await request("GET", "/api/me/fines", generateToken(user));
    const fine = mine.json.fines.find((f) => f.penaltyId === String(penalty.penalty_id));
    assert.equal(fine.status, "Unpaid");
    assert.equal(fine.balance, 150);
    assert.equal(fine.receiptNo, null);
    assert.equal(mine.json.totalBalance, 150);
    assert.equal((await getAdminDashboardData()).unpaidFineBalance, unpaidBefore + 150, "the dashboard counts the fine as unpaid again");

    // Only a Completed payment can be voided
    const again = await request("POST", `/api/fines/payments/${payment.paymentId}/void`, adminToken, { reason: "Twice" });
    assert.equal(again.status, 409);
  });

  it("a voided payment's receipt number can be used for the correct payment", async () => {
    const wrong = await makeStudentWithLoan();
    const right = await makeStudentWithLoan();
    const wrongPenalty = await makePenalty(wrong.loan);
    const rightPenalty = await makePenalty(right.loan);
    const receiptNo = `VOID-REUSE-${stamp}`;
    const { payment } = await pay(wrongPenalty, receiptNo);

    await assert.rejects(pay(rightPenalty, receiptNo), (err) => err.status === 409);
    await voidPayment(payment.paymentId, { reason: "Paid by another student" }, admin.user_id);

    const redo = await pay(rightPenalty, receiptNo);
    assert.equal(redo.fine.status, "Paid");
    assert.equal(await Payment.count({ where: { receipt_no: receiptNo } }), 2);
    // ...but never twice among non-voided payments
    await voidPayment(redo.payment.paymentId, { reason: "Test" }, admin.user_id);
    await pay(rightPenalty, receiptNo);
    await assert.rejects(pay(wrongPenalty, receiptNo), (err) => err.status === 409);
  });

  it("a void racing a new payment on the same penalty leaves the fine consistent", async () => {
    for (let i = 0; i < 5; i += 1) {
      const penalty = await makePenalty(borrow);
      const { payment } = await pay(penalty, `VOID-RACE-${stamp}-${i}-a`);

      const [voided, repaid] = await Promise.allSettled([
        voidPayment(payment.paymentId, { reason: "Race" }, admin.user_id),
        pay(penalty, `VOID-RACE-${stamp}-${i}-b`),
      ]);
      assert.equal(voided.status, "fulfilled", String(voided.reason));
      if (repaid.status === "rejected") assert.ok([400, 409].includes(repaid.reason.status), String(repaid.reason));

      const completed = await Payment.count({ where: { penalty_id: penalty.penalty_id, payment_status: "Completed" } });
      const status = (await Penalty.findByPk(penalty.penalty_id)).status;
      assert.equal(completed, repaid.status === "fulfilled" ? 1 : 0);
      assert.equal(status, completed === 1 ? "Paid" : "Unpaid");
    }
  });
});
