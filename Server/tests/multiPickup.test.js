// Server/tests/multiPickup.test.js
// A student picks several ready books into one desk code; staff release them in one batch.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import {
  Author, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Notification,
  Student, StudentVerification, User, sequelize,
} from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import { issueDeskCode } from "../utils/deskCode.js";
import { createBorrowRequest } from "../services/borrowRequestService.js";
import { listBorrowRequestsQueue } from "../services/borrowFlowService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import app from "../app.js";

const stamp = Date.now();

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

describe("Multi-book pickup", () => {
  const users = [];
  const books = [];
  let seq = 0;
  let term;
  let category;
  let author;
  let librarian;
  let libToken;

  async function makeUser(role) {
    seq += 1;
    const user = await User.create({
      email: `mp_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "x", role, status: "Active",
      first_name: "Multi", last_name: `${role} ${seq}`, email_verified: true,
    });
    users.push(user);
    if (role === "Student") {
      await Student.create({ user_id: user.user_id, student_number: `MP-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 2 });
      await StudentVerification.create({
        user_id: user.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
        reviewed_by: librarian.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -1), valid_until: term.end_date,
      });
    }
    return user;
  }

  // An Approved request with its assigned copy, as createBorrowRequest leaves it.
  async function ready(student) {
    seq += 1;
    const book = await Book.create({ title: `MP Book ${stamp}-${seq}`, isbn: `MP-${stamp}-${seq}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    books.push(book);
    await BookCopy.create({ book_id: book.book_id, accession_no: `MP-${stamp}-${seq}-0`, status: "Available", condition_status: "Good" });
    const request = await createBorrowRequest(student.user_id, book.book_id);
    const copy = await BookCopy.findByPk(request.assignedCopyId);
    return { id: request.requestId, copy, borrowId: request.borrowId };
  }

  const issue = (user, ids) => call("GET", `/api/me/desk-code?requests=${ids.join(",")}`, generateToken(user));
  const lookup = (code) => call("GET", `/api/staff/desk-code/${encodeURIComponent(code)}`, libToken);
  const batch = (items, token = libToken) => call("POST", "/api/borrow-requests/batch-handover", token, { items });

  before(async () => {
    term = await getOrCreateTermForDate(new Date());
    librarian = await User.create({
      email: `mp_staff_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Librarian", status: "Active",
      first_name: "Multi", last_name: "Librarian", email_verified: true,
    });
    libToken = generateToken(librarian);
    category = await Category.create({ category_name: `MP ${stamp}` });
    author = await Author.create({ first_name: "Multi", last_name: `Pickup ${stamp}` });
  });

  after(async () => {
    const userIds = [...users.map((u) => u.user_id), librarian.user_id];
    const bookIds = books.map((b) => b.book_id);
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await BorrowedBook.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  const issueLoans = (user, ids) => call("GET", `/api/me/desk-code?loans=${ids.join(",")}`, generateToken(user));
  const handOver = async (r) => {
    const res = await batch([{ requestId: r.id, copyBarcode: r.copy.accession_no }]);
    assert.equal(res.json.data.released, 1);
  };

  it("MP1 no query, or both queries, or none of the two, is a 400 (no per-student code)", async () => {
    const student = await makeUser("Student");
    const token = generateToken(student);
    assert.equal((await call("GET", "/api/me/desk-code", token)).status, 400);
    assert.equal((await call("GET", "/api/me/desk-code?requests=1&loans=2", token)).status, 400);
    assert.equal((await call("GET", "/api/me/desk-code?foo=1", token)).status, 400);
  });

  it("MP2 a PICKUP code (single or several) is URL-safe and returns kind and only its requests", async () => {
    const student = await makeUser("Student");
    const [a, b, c] = [await ready(student), await ready(student), await ready(student)];
    const issued = await issue(student, [c.id, a.id]);
    assert.equal(issued.status, 200);
    assert.deepEqual(Object.keys(issued.json.data).sort(), ["code", "refreshAt"]);
    assert.match(issued.json.data.code, /^[0-9A-Z]+-[0-9A-Z]{6}-P(-[0-9A-Z]+){2}$/);
    const found = await lookup(issued.json.data.code);
    assert.equal(found.status, 200);
    assert.equal(found.json.data.kind, "PICKUP");
    assert.deepEqual(found.json.data.requestIds, [a.id, c.id].map(String));
    assert.equal(found.json.data.loanIds, null);
    assert.equal(found.json.data.pickedRequestIds, undefined);
    const single = await lookup((await issue(student, [b.id])).json.data.code);
    assert.deepEqual(single.json.data.requestIds, [String(b.id)]);
  });

  it("MP3 a RETURN code (single or several) returns kind and only its loans; the kind cannot be swapped", async () => {
    const student = await makeUser("Student");
    const [a, b, c] = [await ready(student), await ready(student), await ready(student)];
    for (const r of [a, b, c]) await handOver(r);
    const issued = await issueLoans(student, [b.borrowId, a.borrowId]);
    assert.equal(issued.status, 200);
    assert.match(issued.json.data.code, /^[0-9A-Z]+-[0-9A-Z]{6}-R(-[0-9A-Z]+){2}$/);
    const found = await lookup(issued.json.data.code);
    assert.equal(found.json.data.kind, "RETURN");
    assert.deepEqual(found.json.data.loanIds, [a.borrowId, b.borrowId].map(String));
    assert.equal(found.json.data.requestIds, null);
    const single = await lookup((await issueLoans(student, [c.borrowId])).json.data.code);
    assert.deepEqual(single.json.data.loanIds, [String(c.borrowId)]);
    // Edited ids or kind
    const parts = issued.json.data.code.split("-");
    assert.equal((await lookup([...parts.slice(0, 2), "P", ...parts.slice(3)].join("-"))).status, 404);
    assert.equal((await lookup(`${issued.json.data.code}-${c.borrowId.toString(32).toUpperCase()}`)).status, 404);
    assert.equal((await lookup([...parts.slice(0, 3), c.borrowId.toString(32).toUpperCase(), parts[4]].join("-"))).json.code, "DESK_CODE_INVALID");
  });

  it("MP4 issuing a PICKUP code refuses another student's, not-Approved, duplicate, 0 and 11 ids", async () => {
    const student = await makeUser("Student");
    const other = await makeUser("Student");
    const mine = [await ready(student), await ready(student)];
    const theirs = await ready(other);
    const done = await ready(student);
    await BorrowRequest.update({ status: "Cancelled" }, { where: { request_id: done.id } });

    const refused = await issue(student, [mine[0].id, theirs.id]);
    assert.equal(refused.status, 400);
    assert.equal(refused.json.error, "One of the books is not ready for pickup.");
    assert.equal((await issue(student, [theirs.id])).status, 400);
    assert.equal((await issue(student, [done.id])).status, 400);
    assert.equal((await issue(student, [mine[0].id, done.id])).status, 400);
    assert.equal((await issue(student, [mine[0].id, mine[0].id])).status, 400);
    assert.equal((await issue(student, [])).status, 400);
    assert.equal((await issue(student, Array.from({ length: 11 }, (_, i) => i + 1))).status, 400);
    assert.equal((await call("GET", "/api/me/desk-code?requests=1,x", generateToken(student))).status, 400);
    assert.equal((await issue(student, [mine[0].id])).status, 200);
  });

  it("MP4b issuing a RETURN code refuses another student's, Reserved and Returned loans, duplicates and 11 ids", async () => {
    const student = await makeUser("Student");
    const other = await makeUser("Student");
    const [mine, theirs, reserved, returned] = [await ready(student), await ready(other), await ready(student), await ready(student)];
    await handOver(mine);
    await handOver(theirs);
    await handOver(returned);
    await BorrowedBook.update({ status: "Returned" }, { where: { borrow_id: returned.borrowId } });

    const refused = await issueLoans(student, [mine.borrowId, theirs.borrowId]);
    assert.equal(refused.status, 400);
    assert.equal(refused.json.error, "One of the books is not on loan to you.");
    assert.equal((await issueLoans(student, [theirs.borrowId])).status, 400);
    assert.equal((await issueLoans(student, [reserved.borrowId])).status, 400);
    assert.equal((await issueLoans(student, [returned.borrowId])).status, 400);
    assert.equal((await issueLoans(student, [mine.borrowId, mine.borrowId])).status, 400);
    assert.equal((await issueLoans(student, Array.from({ length: 11 }, (_, i) => i + 1))).status, 400);
    assert.equal((await issueLoans(student, [mine.borrowId])).status, 200);
  });

  it("MP5 a code from an old window is refused", async () => {
    const student = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    const old = issueDeskCode(student.user_id, "PICKUP", [a.id, b.id], Date.now() - 11 * 60 * 1000);
    assert.equal((await lookup(old.code)).status, 404);
  });

  it("MP6 a lookup returns the code owner and never anyone else", async () => {
    const student = await makeUser("Student");
    const other = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    const { code } = (await issue(student, [a.id, b.id])).json.data;
    const found = await lookup(code);
    assert.equal(found.json.data.id, String(student.user_id));
    assert.notEqual(found.json.data.id, String(other.user_id));
    // Another student's id swapped in under the same MAC is refused.
    const [, ...rest] = code.split("-");
    assert.equal((await lookup([other.user_id.toString(32).toUpperCase(), ...rest].join("-"))).status, 404);
  });

  it("MP7 a batch of two books releases both", async () => {
    const student = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    const res = await batch([
      { requestId: a.id, copyBarcode: a.copy.accession_no },
      { requestId: b.id, copyBarcode: b.copy.accession_no.toLowerCase() },
    ]);
    assert.equal(res.status, 200);
    assert.equal(res.json.data.released, 2);
    assert.equal(res.json.data.failed, 0);
    for (const r of [a, b]) {
      assert.equal((await BorrowedBook.findByPk(r.borrowId)).status, "Borrowed");
      assert.equal((await BookCopy.findByPk(r.copy.copy_id)).status, "Borrowed");
      assert.equal((await BorrowRequest.findByPk(r.id)).status, "Fulfilled");
    }
  });

  // A quantity-2 Approved request: two Reserved loans, one request id.
  async function readyQty2(student) {
    seq += 1;
    const book = await Book.create({ title: `MP Q2 ${stamp}-${seq}`, isbn: `MPQ-${stamp}-${seq}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    books.push(book);
    for (const n of [0, 1]) await BookCopy.create({ book_id: book.book_id, accession_no: `MPQ-${stamp}-${seq}-${n}`, status: "Available", condition_status: "Good" });
    const request = await createBorrowRequest({ userId: student.user_id, bookId: book.book_id, quantity: 2 });
    const loans = await BorrowedBook.findAll({ where: { request_id: request.requestId }, order: [["borrow_id", "ASC"]] });
    return { id: request.requestId, loans, copies: await BookCopy.findAll({ where: { copy_id: loans.map((l) => l.copy_id) }, order: [["copy_id", "ASC"]] }) };
  }

  it("MP7c the staff request queue lists a quantity-2 request once, also when searched by its second copy", async () => {
    const student = await makeUser("Student");
    const q = await readyQty2(student);
    const mine = (rows) => rows.filter((r) => String(r.id) === String(q.id));
    const page = await listBorrowRequestsQueue({ statuses: ["Approved"], page: 1, limit: 100 });
    assert.equal(mine(page.requests).length, 1, "one row for the request");
    assert.equal(mine(page.requests)[0].quantity, 2);
    assert.ok(q.copies.some((c) => String(c.copy_id) === String(mine(page.requests)[0].copy?.id)), "shows one of its reserved copies");
    const ids = page.requests.map((r) => String(r.id));
    assert.equal(new Set(ids).size, ids.length, "no request repeats on the page");
    const byBarcode = await listBorrowRequestsQueue({ statuses: ["Approved"], search: q.copies[1].accession_no, page: 1, limit: 10 });
    assert.deepEqual(byBarcode.requests.map((r) => String(r.id)), [String(q.id)]);
  });

  it("MP7b a quantity-2 request in a PICKUP code and a batch: one scanned barcode releases both copies", async () => {
    const student = await makeUser("Student");
    const q = await readyQty2(student);
    assert.equal(q.loans.length, 2);
    const found = await lookup((await issue(student, [q.id])).json.data.code);
    assert.deepEqual(found.json.data.requestIds, [String(q.id)]);
    const res = await batch([{ requestId: q.id, copyBarcode: q.copies[1].accession_no }]);
    assert.equal(res.json.data.released, 1);
    assert.equal(res.json.data.failed, 0);
    for (const l of await BorrowedBook.findAll({ where: { request_id: q.id } })) assert.equal(l.status, "Borrowed");
    for (const c of await BookCopy.findAll({ where: { copy_id: q.copies.map((x) => x.copy_id) } })) assert.equal(c.status, "Borrowed");
    assert.equal((await BorrowRequest.findByPk(q.id)).status, "Fulfilled");
  });

  it("MP8 one wrong barcode fails alone and the other is still released", async () => {
    const student = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    const res = await batch([
      { requestId: a.id, copyBarcode: "WRONG-CODE" },
      { requestId: b.id, copyBarcode: b.copy.accession_no },
    ]);
    assert.equal(res.status, 200);
    assert.equal(res.json.data.released, 1);
    assert.equal(res.json.data.failed, 1);
    assert.equal(res.json.data.results[0].ok, false);
    assert.equal(res.json.data.results[0].code, "BARCODE_MISMATCH");
    assert.equal(res.json.data.results[1].ok, true);
    assert.equal((await BorrowedBook.findByPk(a.borrowId)).status, "Reserved");
    assert.equal((await BorrowedBook.findByPk(b.borrowId)).status, "Borrowed");
  });

  it("MP9 books of two students are refused and nothing is released", async () => {
    const s1 = await makeUser("Student");
    const s2 = await makeUser("Student");
    const [a, b] = [await ready(s1), await ready(s2)];
    const res = await batch([
      { requestId: a.id, copyBarcode: a.copy.accession_no },
      { requestId: b.id, copyBarcode: b.copy.accession_no },
    ]);
    assert.equal(res.status, 422);
    assert.equal(res.json.code, "BATCH_MIXED_STUDENTS");
    assert.equal((await BorrowedBook.findByPk(a.borrowId)).status, "Reserved");
    assert.equal((await BorrowedBook.findByPk(b.borrowId)).status, "Reserved");
  });

  it("MP10 an unknown request id fails on its own", async () => {
    const student = await makeUser("Student");
    const a = await ready(student);
    const res = await batch([
      { requestId: 2147483000, copyBarcode: "X" },
      { requestId: a.id, copyBarcode: a.copy.accession_no },
    ]);
    assert.equal(res.status, 200);
    assert.equal(res.json.data.results[0].code, "REQUEST_NOT_FOUND");
    assert.equal(res.json.data.released, 1);
  });

  it("MP11 a missing barcode, a duplicate id or 11 items is a 400 and releases nothing", async () => {
    const student = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    assert.equal((await batch([{ requestId: a.id, copyBarcode: a.copy.accession_no }, { requestId: b.id }])).status, 400);
    assert.equal((await batch([{ requestId: a.id, copyBarcode: "  " }])).status, 400);
    assert.equal((await batch([{ requestId: a.id, copyBarcode: "X" }, { requestId: a.id, copyBarcode: "X" }])).status, 400);
    assert.equal((await batch(Array.from({ length: 11 }, (_, i) => ({ requestId: i + 1, copyBarcode: "X" })))).status, 400);
    assert.equal((await batch([])).status, 400);
    assert.equal((await BorrowedBook.findByPk(a.borrowId)).status, "Reserved");
  });

  it("MP12 students and anonymous callers cannot batch-release", async () => {
    const student = await makeUser("Student");
    const a = await ready(student);
    const items = [{ requestId: a.id, copyBarcode: a.copy.accession_no }];
    assert.equal((await batch(items, generateToken(student))).status, 403);
    assert.equal((await batch(items, null)).status, 401);
    assert.equal((await BorrowedBook.findByPk(a.borrowId)).status, "Reserved");
  });
});
