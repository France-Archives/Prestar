// Payment history: method filter (CASH/ONLINE) and the cash/online summary over all matching rows.
import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import { Op } from "sequelize";
import {
  Author, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Payment, Penalty, Student, StudentVerification, User,
} from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import generateToken from "../utils/generateToken.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import app from "../app.js";

async function get(url, token) {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { headers: { authorization: `Bearer ${token}` } });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  } finally {
    server.close();
  }
}

const stamp = Date.now();
const prefix = `PMS${stamp}`;

describe("Payment history method filter and summary", () => {
  let admin, librarian, student, author, category, book, loan, librarianToken, studentToken;

  async function addPayment(tag, { method = "Cash", status = "Completed", amount, fee = 0 }) {
    const penalty = await Penalty.create({ borrow_id: loan.borrow_id, penalty_type: "Damaged Book", amount, status: status === "Completed" ? "Paid" : "Unpaid", reason: "t", created_by: librarian.user_id });
    return Payment.create({
      penalty_id: penalty.penalty_id, amount, fee_amount: fee, payment_method: method, payment_status: status,
      receipt_no: status === "Pending" ? null : `${prefix}-${tag}`, paid_at: new Date(), received_by: method === "Cash" ? librarian.user_id : null,
      transaction_reference: method === "Online" ? `ps-${stamp}-${tag}` : null,
      ...(status === "Voided" ? { voided_by: admin.user_id, voided_at: new Date(), void_reason: "mistake" } : {}),
    });
  }

  before(async () => {
    admin = await User.create({ email: `pms_admin_${stamp}@prestar.edu`, password_hash: "x", role: "Admin", status: "Active", first_name: "Ada", last_name: "Admin", email_verified: true });
    librarian = await User.create({ email: `pms_lib_${stamp}@prestar.edu`, password_hash: "x", role: "Librarian", status: "Active", first_name: "Lib", last_name: "Rarian", email_verified: true });
    student = await User.create({ email: `pms_stu_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active", first_name: "Stu", last_name: "Dent", email_verified: true });
    librarianToken = generateToken(librarian);
    studentToken = generateToken(student);
    await Student.create({ user_id: student.user_id, student_number: `PMS-${String(stamp).slice(-6)}`, college: "CCS", course: "BSCS", year_level: 1 });
    author = await Author.create({ first_name: "Pms", last_name: `Author ${stamp}` });
    category = await Category.create({ category_name: `Pms ${stamp}` });
    book = await Book.create({ title: `Pms Book ${stamp}`, isbn: `PMS-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    const term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: student.user_id, term_id: term.term_id, proof_file: "cor.png", status: "Approved",
      reviewed_by: librarian.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -10), valid_until: term.end_date,
    });
    const copy = await BookCopy.create({ book_id: book.book_id, accession_no: `PMS-${stamp}`, status: "Available", condition_status: "Good" });
    const req = await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, requested_days: 7, status: "Fulfilled" });
    loan = await BorrowedBook.create({
      request_id: req.request_id, book_id: book.book_id, copy_id: copy.copy_id, status: "Returned",
      borrow_date: new Date(Date.now() - 10 * 86400000), due_date: addDays(todayInLibraryTz(), -3), issued_by: librarian.user_id,
    });
    // 7 cash (10.50 each), 6 online (100 each, fee 13 that must never be summed), plus rows that must not count.
    for (let i = 0; i < 7; i += 1) await addPayment(`C${i}`, { amount: 10.5 });
    for (let i = 0; i < 6; i += 1) await addPayment(`O${i}`, { method: "Online", amount: 100, fee: 13 });
    await addPayment("VC", { amount: 999 });
    await addPayment("VCX", { amount: 999, status: "Voided" });
    await addPayment("VO", { method: "Online", amount: 777, status: "Voided", fee: 13 });
    await addPayment("PO", { method: "Online", amount: 555, status: "Pending" });
  });

  after(async () => {
    const penaltyIds = (await Penalty.findAll({ where: { borrow_id: loan.borrow_id } })).map((p) => p.penalty_id);
    await Payment.destroy({ where: { penalty_id: { [Op.in]: penaltyIds } } });
    await Penalty.destroy({ where: { penalty_id: { [Op.in]: penaltyIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: loan.borrow_id } });
    await BorrowRequest.destroy({ where: { book_id: book.book_id } });
    await BookCopy.destroy({ where: { book_id: book.book_id } });
    await StudentVerification.destroy({ where: { user_id: student.user_id } });
    await Student.destroy({ where: { user_id: student.user_id } });
    await book.destroy();
    await author.destroy();
    await category.destroy();
    await User.destroy({ where: { user_id: { [Op.in]: [admin.user_id, librarian.user_id, student.user_id] } } });
  });

  const list = (qs) => get(`/api/fines/payments?search=${prefix}${qs}`, librarianToken);

  it("method=ONLINE returns only online rows and the filtered total; CASH likewise", async () => {
    const online = await list("&method=ONLINE&limit=5");
    assert.equal(online.status, 200, online.text);
    assert.equal(online.json.total, 7); // 6 completed + 1 voided online (pending is not listed)
    assert.equal(online.json.data.length, 5);
    assert.ok(online.json.data.every((p) => p.paymentMethod === "Online"));
    const cash = await list("&method=CASH&limit=5");
    assert.equal(cash.json.total, 9); // 7 + 1 voided + the 999 completed
    assert.ok(cash.json.data.every((p) => p.paymentMethod === "Cash"));
    assert.equal((await list("&limit=5")).json.total, 16);
  });

  it("an unknown method is a 400", async () => {
    assert.equal((await list("&method=CHECK")).status, 400);
    assert.equal((await list("&method=cash")).status, 400);
  });

  it("the summary covers every matching row, not one page, and ignores the method filter", async () => {
    const expected = { online: { count: 6, amount: 600 }, cash: { count: 8, amount: 1072.5 }, total: { count: 14, amount: 1672.5 } };
    for (const qs of ["&limit=5", "&limit=5&page=3", "&method=ONLINE&limit=5", "&method=CASH&limit=5"]) {
      assert.deepEqual((await list(qs)).json.summary, expected, qs);
    }
  });

  it("voided and pending payments are excluded and the Xendit fee is never added", async () => {
    const { summary } = (await list("")).json;
    assert.equal(summary.online.amount, 600); // not 6 x 113, not +777 voided, not +555 pending
    assert.equal(summary.cash.count, 8); // voided cash 999 not counted
  });

  it("the summary follows the search text", async () => {
    const one = await get(`/api/fines/payments?search=${prefix}-O3`, librarianToken);
    assert.deepEqual(one.json.summary, { online: { count: 1, amount: 100 }, cash: { count: 0, amount: 0 }, total: { count: 1, amount: 100 } });
  });

  it("students cannot read the payment history", async () => {
    assert.equal((await get("/api/fines/payments", studentToken)).status, 403);
  });
});
