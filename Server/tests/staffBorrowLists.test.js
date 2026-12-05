// Server/tests/staffBorrowLists.test.js
// GET /api/borrow-requests (staff view) and GET /api/borrowed-books: status lists, search, paging.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import { Author, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Student, StudentVerification, User, sequelize } from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

const stamp = Date.now();
const SAME_TIME = new Date("2026-01-15T08:00:00Z");
const ALL_REQUEST_STATUSES = "Pending,Approved,Rejected,Cancelled,Fulfilled,Expired";

describe("Staff borrow request and loan lists", () => {
  const users = [];
  const bookIds = [];
  let token;
  let category;
  let author;
  let nameA;
  let numberB;
  let staff;
  let term;

  async function get(url) {
    const server = app.listen(0);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { headers: { authorization: `Bearer ${token}` } });
      return { status: res.status, json: await res.json().catch(() => null) };
    } finally {
      server.close();
    }
  }

  async function makeStudent(firstName, lastName, number) {
    const user = await User.create({
      email: `lists_${stamp}_${users.length}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active",
      first_name: firstName, last_name: lastName, email_verified: true,
    });
    users.push(user);
    await Student.create({ user_id: user.user_id, student_number: number, college: "CCS", course: "BSCS", year_level: 2 });
    // the database only lets a student with an approved COR for the active term have requests
    await StudentVerification.create({
      user_id: user.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
      reviewed_by: staff.user_id, reviewed_at: new Date(), valid_from: "2020-01-01", valid_until: term.end_date,
    });
    return user;
  }

  async function makeRequest(student, title, copyNo, requestStatus, loanStatus, requestDate = SAME_TIME) {
    const book = await Book.create({ title, isbn: `QL-${stamp}-${bookIds.length}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    bookIds.push(book.book_id);
    const copy = await BookCopy.create({ book_id: book.book_id, accession_no: copyNo, status: "Available", condition_status: "Good" });
    const request = await BorrowRequest.create({
      user_id: student.user_id, book_id: book.book_id, status: requestStatus, requested_days: 7, request_date: requestDate,
    });
    if (loanStatus) {
      await BorrowedBook.create({
        request_id: request.request_id, book_id: book.book_id, copy_id: copy.copy_id, status: loanStatus,
        ...(loanStatus === "Reserved" || loanStatus === "Cancelled" ? {} : { borrow_date: "2026-01-20", due_date: "2026-02-03", issued_by: staff.user_id }),
      });
    }
    return request;
  }

  before(async () => {
    staff = await User.create({
      email: `lists_staff_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Librarian", status: "Active",
      first_name: "Lists", last_name: "Librarian", email_verified: true,
    });
    token = generateToken(staff);
    term = await getOrCreateTermForDate(new Date());
    category = await Category.create({ category_name: `Lists ${stamp}` });
    author = await Author.create({ first_name: "Lists", last_name: `Author ${stamp}` });
    nameA = `Qlist${stamp}`;
    numberB = `QL-${stamp}-B`;
    const a = await makeStudent("Zelda", nameA, `QL-${stamp}-A`);
    const b = await makeStudent("Yuri", `Other${stamp}`, numberB);
    // Student A: 25 requests with the SAME request_date, five of each shape.
    const shapes = [["Pending", null], ["Approved", "Reserved"], ["Fulfilled", "Borrowed"], ["Fulfilled", "Returned"], ["Cancelled", "Cancelled"]];
    for (let i = 0; i < 25; i += 1) {
      const [requestStatus, loanStatus] = shapes[i % 5];
      await makeRequest(a, `Listbook ${stamp} ${i}`, `QC-${stamp}-${i}`, requestStatus, loanStatus);
    }
    // Student B: the oldest request and the lowest loan id, so unfiltered it sits on the last page.
    await makeRequest(b, `Needlework ${stamp}`, `ZNC-${stamp}`, "Fulfilled", "Returned", new Date("2025-01-01T00:00:00Z"));
  });

  after(async () => {
    const ids = users.map((u) => u.user_id);
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: ids } } });
    await BorrowedBook.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: ids } } });
    await User.destroy({ where: { user_id: { [Op.in]: [...ids, staff.user_id] } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  const listRequests = (query) => get(`/api/borrow-requests?${query}`);
  const listLoans = (query) => get(`/api/borrowed-books?${query}`);

  describe("borrow requests", () => {
    it("pages through every request exactly once even when they share a timestamp", async () => {
      const seen = [];
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        const res = await listRequests(`status=${ALL_REQUEST_STATUSES}&search=${stamp}&limit=4&page=${page}`);
        assert.equal(res.status, 200);
        assert.equal(res.json.pagination.total, 26);
        totalPages = res.json.pagination.totalPages;
        seen.push(...res.json.requests.map((r) => r.id));
      }
      assert.equal(totalPages, 7);
      assert.equal(seen.length, 26);
      assert.equal(new Set(seen).size, 26);
      // newest first; the id breaks the tie among the equal timestamps
      const sameTime = seen.slice(0, 25);
      assert.deepEqual(sameTime, [...sameTime].sort((x, y) => y - x));
    });

    it("total is the filtered total, and a status list narrows it", async () => {
      const pending = await listRequests(`status=Pending&search=${stamp}`);
      assert.equal(pending.json.pagination.total, 5);
      const two = await listRequests(`status=Pending,Approved&search=${stamp}&limit=50`);
      assert.equal(two.json.pagination.total, 10);
      assert.ok(two.json.requests.every((r) => ["Pending", "Approved"].includes(r.status)));
      assert.equal((await listRequests(`status=${ALL_REQUEST_STATUSES}&search=${stamp}&limit=1`)).json.pagination.total, 26);
    });

    it("search finds the oldest row by student number, name, title and copy code", async () => {
      for (const term of [numberB, "Yuri", `Yuri Other${stamp}`, "yuri other", `Needlework ${stamp}`, `ZNC-${stamp}`]) {
        const res = await listRequests(`status=${ALL_REQUEST_STATUSES}&search=${encodeURIComponent(term)}&limit=4`);
        assert.equal(res.status, 200, term);
        const found = res.json.requests.filter((r) => r.student.studentNumber === numberB);
        assert.equal(found.length, 1, term);
        assert.equal(found[0].copy.accessionNo, `ZNC-${stamp}`);
      }
      const byCopy = await listRequests(`status=${ALL_REQUEST_STATUSES}&search=QC-${stamp}-7`);
      assert.deepEqual(byCopy.json.requests.map((r) => r.student.name), [`Zelda ${nameA}`]);
    });

    it("treats % and _ in the search literally", async () => {
      assert.equal((await listRequests(`status=${ALL_REQUEST_STATUSES}&search=${encodeURIComponent(`%${stamp}`)}`)).json.pagination.total, 0);
      assert.equal((await listRequests(`status=${ALL_REQUEST_STATUSES}&search=${encodeURIComponent(`QC_${stamp}`)}`)).json.pagination.total, 0);
    });

    it("exposes the reserved copy but not a cancelled one, and finds one request by id", async () => {
      const res = await listRequests(`status=${ALL_REQUEST_STATUSES}&search=${stamp}&limit=50`);
      const byTitle = (n) => res.json.requests.find((r) => r.book.title === `Listbook ${stamp} ${n}`);
      assert.equal(byTitle(1).copy.accessionNo, `QC-${stamp}-1`); // Approved + Reserved
      assert.equal(byTitle(4).copy, null); // Cancelled + Cancelled loan
      assert.equal(byTitle(0).copy, null); // Pending
      const one = await listRequests(`status=Approved&id=${byTitle(1).id}&limit=1`);
      assert.deepEqual(one.json.requests.map((r) => r.id), [byTitle(1).id]);
      assert.equal((await listRequests(`status=Pending&id=${byTitle(1).id}`)).json.requests.length, 0);
    });

    it("defaults to Pending when status is absent or empty", async () => {
      for (const q of ["", "status="]) {
        const res = await listRequests(`${q}&search=${stamp}`);
        assert.equal(res.status, 200);
        assert.equal(res.json.pagination.total, 5);
      }
    });

    it("answers 400, never 500, for bad status, paging, search and id input", async () => {
      for (const q of [
        "status=Approved,Bogus", "status=Bogus", "status=Pending,", "status=Pending&status=Approved",
        "page=0", "page=abc", "page=-1", "limit=0", "limit=100000", "limit=1.5", "search=a&search=b", "id=abc", "id=0",
      ]) {
        assert.equal((await listRequests(q)).status, 400, q);
      }
    });

    it("rejects students and anonymous callers", async () => {
      const student = await makeStudent("Plain", `Student${stamp}`, `QL-${stamp}-S`);
      const server = app.listen(0);
      try {
        const base = `http://127.0.0.1:${server.address().port}/api/borrow-requests`;
        assert.equal((await fetch(base)).status, 401);
        assert.equal((await fetch(base, { headers: { authorization: `Bearer ${generateToken(student)}` } })).status, 403);
      } finally {
        server.close();
      }
    });
  });

  describe("borrowed books", () => {
    it("lists a status list, newest first, one page at a time with the filtered total", async () => {
      const seen = [];
      for (let page = 1; page <= 4; page += 1) {
        const res = await listLoans(`status=Returned,Lost&search=${stamp}&limit=3&page=${page}`);
        assert.equal(res.status, 200);
        assert.equal(res.json.pagination.total, 6); // 5 for Zelda + 1 for Yuri
        assert.ok(res.json.loans.every((l) => ["Returned", "Lost"].includes(l.status)));
        seen.push(...res.json.loans.map((l) => l.id));
      }
      assert.equal(new Set(seen).size, 6);
      assert.deepEqual(seen, [...seen].sort((x, y) => y - x));
      assert.equal((await listLoans(`status=Borrowed&search=${stamp}`)).json.pagination.total, 5);
    });

    it("search finds the oldest loan by student number, name, title and copy code", async () => {
      for (const term of [numberB, "Yuri", "yuri other", `Needlework ${stamp}`, `ZNC-${stamp}`]) {
        const res = await listLoans(`status=Returned,Lost&search=${encodeURIComponent(term)}&limit=3`);
        assert.equal(res.status, 200, term);
        assert.equal(res.json.pagination.total, 1, term);
        assert.equal(res.json.loans[0].student.studentNumber, numberB);
      }
    });

    it("answers 400, never 500, for bad status, paging and search input", async () => {
      for (const q of [
        "status=Borrowed,Bogus", "status=Bogus", "status=Borrowed,", "status=Borrowed&status=Lost", "page=0", "page=abc",
        "limit=100000", "search=a&search=b",
      ]) {
        assert.equal((await listLoans(q)).status, 400, q);
      }
    });
  });
});
