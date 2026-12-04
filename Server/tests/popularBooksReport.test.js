// Server/tests/popularBooksReport.test.js
// GET /api/admin/reports/popular-books: top N titles by loans issued in a date range (REPORTS_VIEW).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import {
  Author,
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Category,
  Student,
  StudentVerification,
  User,
} from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

const stamp = Date.now();

async function get(url, token) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } finally {
    server.close();
  }
}

describe("Popular books report", () => {
  let admin;
  let student;
  let category;
  let author;
  const books = [];

  // `count` loans of a new title, all borrowed on `borrowDate`.
  async function bookWithLoans(count, borrowDate, status = "Returned") {
    const book = await Book.create({
      title: `Popular ${stamp} ${books.length}`,
      isbn: `POP-${stamp}-${books.length}`,
      category_id: category.category_id,
      author_id: author.author_id,
      status: "Active",
    });
    books.push(book);
    for (let i = 0; i < count; i += 1) {
      const copy = await BookCopy.create({
        book_id: book.book_id, accession_no: `POP-${stamp}-${book.book_id}-${i}`, status: "Available", condition_status: "Good",
      });
      const request = await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, status: "Fulfilled", requested_days: 7 });
      await BorrowedBook.create({
        request_id: request.request_id, book_id: book.book_id, copy_id: copy.copy_id, status,
        borrow_date: borrowDate, due_date: "2001-12-31", issued_by: admin.user_id,
      });
    }
    return book;
  }

  before(async () => {
    admin = await User.create({
      email: `pop_admin_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Admin", status: "Active",
      first_name: "Pop", last_name: "Admin", email_verified: true,
    });
    student = await User.create({
      email: `pop_student_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active",
      first_name: "Pop", last_name: "Student", email_verified: true,
    });
    // borrow_requests' eligibility trigger needs a students row and an Approved COR for the Active term
    await Student.create({ user_id: student.user_id, student_number: `POP-${String(stamp).slice(-8)}`, college: "CCS", course: "BSCS", year_level: 1 });
    const term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: student.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
      reviewed_by: admin.user_id, reviewed_at: new Date(),
    });
    category = await Category.create({ category_name: `Popular ${stamp}` });
    author = await Author.create({ first_name: "Pop", last_name: `Author ${stamp}` });
  });

  after(async () => {
    const bookIds = books.map((b) => b.book_id);
    await BorrowedBook.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await StudentVerification.destroy({ where: { user_id: student.user_id } });
    await Student.destroy({ where: { user_id: student.user_id } });
    await User.destroy({ where: { user_id: { [Op.in]: [admin.user_id, student.user_id] } } });
    await author.destroy();
    await category.destroy();
  });

  it("ranks titles by loans issued in the range and honours the limit", async () => {
    const top = await bookWithLoans(3, "2001-01-10T02:00:00Z");
    const second = await bookWithLoans(2, "2001-01-20T02:00:00Z", "Borrowed");
    await bookWithLoans(1, "2001-01-15T02:00:00Z");
    // Loans outside the range do not count
    const outside = await bookWithLoans(5, "2001-03-01T02:00:00Z");

    const token = generateToken(admin);
    const res = await get("/api/admin/reports/popular-books?from=2001-01-01&to=2001-01-31&limit=2", token);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.data.map((r) => [r.bookId, r.loanCount]), [
      [String(top.book_id), 3],
      [String(second.book_id), 2],
    ]);
    assert.ok(!res.json.data.some((r) => r.bookId === String(outside.book_id)));

    const bad = await get("/api/admin/reports/popular-books?limit=0", token);
    assert.equal(bad.status, 400);
  });

  it("requires REPORTS_VIEW", async () => {
    const res = await get("/api/admin/reports/popular-books", generateToken(student));
    assert.equal(res.status, 403);
  });
});
