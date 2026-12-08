// GET /api/admin/students/:id on a student with a COR, a loan, a reservation and a fine.
// It used to 500: it ordered by created_at columns these tables lack and called
// toISOString() on DATEONLY strings.
import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import { Op } from "sequelize";
import {
  Author, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Penalty, Reservation,
  Student, StudentVerification, User,
} from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import generateToken from "../utils/generateToken.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import app from "../app.js";

const stamp = Date.now();

async function get(url, token) {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: res.status, json: await res.json().catch(() => null) };
  } finally {
    server.close();
  }
}

describe("Admin student details", () => {
  let admin, student, author, category, book, loan;

  before(async () => {
    admin = await User.create({ email: `sd_admin_${stamp}@prestar.edu`, password_hash: "x", role: "Admin", status: "Active", first_name: "Ada", last_name: "Admin", email_verified: true });
    student = await User.create({ email: `sd_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active", first_name: "Juan", last_name: "Cruz", email_verified: true });
    await Student.create({ user_id: student.user_id, student_number: `SD-${String(stamp).slice(-6)}`, college: "CCS", course: "BSCS", year_level: 1 });
    const term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: student.user_id, term_id: term.term_id, proof_file: "cor.png", status: "Approved",
      reviewed_by: admin.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -10), valid_until: term.end_date,
    });
    author = await Author.create({ first_name: "Sd", last_name: `Author ${stamp}` });
    category = await Category.create({ category_name: `Sd ${stamp}` });
    book = await Book.create({ title: `Sd Book ${stamp}`, isbn: `SD-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    const copy = await BookCopy.create({ book_id: book.book_id, accession_no: `SD-${stamp}`, status: "Borrowed", condition_status: "Good" });
    const req = await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, requested_days: 7, status: "Fulfilled" });
    loan = await BorrowedBook.create({
      request_id: req.request_id, book_id: book.book_id, copy_id: copy.copy_id, status: "Borrowed",
      borrow_date: new Date(), due_date: addDays(todayInLibraryTz(), 7), issued_by: admin.user_id,
    });
    await Reservation.create({ user_id: student.user_id, book_id: book.book_id, status: "Waiting" });
    await Penalty.create({ borrow_id: loan.borrow_id, penalty_type: "Damaged Book", amount: 100, status: "Unpaid", reason: "Torn", created_by: admin.user_id });
  });

  after(async () => {
    await Penalty.destroy({ where: { borrow_id: loan.borrow_id } });
    await Reservation.destroy({ where: { user_id: student.user_id } });
    await BorrowedBook.destroy({ where: { borrow_id: loan.borrow_id } });
    await BorrowRequest.destroy({ where: { book_id: book.book_id } });
    await BookCopy.destroy({ where: { book_id: book.book_id } });
    await StudentVerification.destroy({ where: { user_id: student.user_id } });
    await Student.destroy({ where: { user_id: student.user_id } });
    await book.destroy();
    await author.destroy();
    await category.destroy();
    await User.destroy({ where: { user_id: { [Op.in]: [admin.user_id, student.user_id] } } });
  });

  it("SD1: returns the student's COR, loan, reservation and fine with ISO dates", async () => {
    const res = await get(`/api/admin/students/${student.user_id}`, generateToken(admin));
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const text = JSON.stringify(res.json);
    for (const key of ["submittedAt", "effectiveFrom", "validUntil", "borrowedAt", "dueAt", "reservedAt", "recordedAt"]) {
      const match = text.match(new RegExp(`"${key}":"([^"]+)"`));
      assert.ok(match, `${key} present`);
      assert.ok(!Number.isNaN(Date.parse(match[1])), `${key} is a date`);
    }
  });
});
