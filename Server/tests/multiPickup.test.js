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

  it("MP1 a plain code still works and has no picked ids", async () => {
    const student = await makeUser("Student");
    const issued = await call("GET", "/api/me/desk-code", generateToken(student));
    assert.equal(issued.status, 200);
    const found = await lookup(issued.json.data.code.toLowerCase());
    assert.equal(found.status, 200);
    assert.equal(found.json.data.pickedRequestIds, null);
  });

  it("MP2 a picked code uses only URL-safe characters and returns the picked ids", async () => {
    const student = await makeUser("Student");
    const [a, b, c] = [await ready(student), await ready(student), await ready(student)];
    const issued = await issue(student, [c.id, a.id]);
    assert.equal(issued.status, 200);
    assert.deepEqual(Object.keys(issued.json.data).sort(), ["code", "refreshAt"]);
    assert.match(issued.json.data.code, /^[0-9A-Z-]+$/);
    const found = await lookup(issued.json.data.code);
    assert.equal(found.status, 200);
    assert.deepEqual(found.json.data.pickedRequestIds, [a.id, c.id].map(String));
    assert.ok(b.id);
  });

  it("MP3 an edited id list is rejected", async () => {
    const student = await makeUser("Student");
    const [a, b, c] = [await ready(student), await ready(student), await ready(student)];
    const { code } = (await issue(student, [a.id, b.id])).json.data;
    const added = `${code}-${c.id.toString(32).toUpperCase()}`;
    assert.equal((await lookup(added)).status, 404);
    const parts = code.split("-");
    parts[3] = c.id.toString(32).toUpperCase();
    const swapped = await lookup(parts.join("-"));
    assert.equal(swapped.status, 404);
    assert.equal(swapped.json.code, "DESK_CODE_INVALID");
    assert.equal((await lookup(parts.slice(0, 3).join("-"))).status, 404);
  });

  it("MP4 issuing refuses another student's, not-Approved, duplicate, 1 and 11 ids", async () => {
    const student = await makeUser("Student");
    const other = await makeUser("Student");
    const mine = [await ready(student), await ready(student)];
    const theirs = await ready(other);
    const done = await ready(student);
    await BorrowRequest.update({ status: "Cancelled" }, { where: { request_id: done.id } });

    const refused = await issue(student, [mine[0].id, theirs.id]);
    assert.equal(refused.status, 400);
    assert.equal(refused.json.error, "One of the picked books is not ready for pickup.");
    assert.equal((await issue(student, [mine[0].id, done.id])).status, 400);
    assert.equal((await issue(student, [mine[0].id, mine[0].id])).status, 400);
    assert.equal((await issue(student, [mine[0].id])).status, 400);
    assert.equal((await issue(student, Array.from({ length: 11 }, (_, i) => i + 1))).status, 400);
    assert.equal((await call("GET", "/api/me/desk-code?requests=1,x", generateToken(student))).status, 400);
  });

  it("MP5 a code from an old window is refused", async () => {
    const student = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    const old = issueDeskCode(student.user_id, Date.now() - 11 * 60 * 1000, [a.id, b.id]);
    assert.equal((await lookup(old.code)).status, 404);
  });

  it("MP6 a picked lookup returns the code owner and never anyone else", async () => {
    const student = await makeUser("Student");
    const other = await makeUser("Student");
    const [a, b] = [await ready(student), await ready(student)];
    const { code } = (await issue(student, [a.id, b.id])).json.data;
    const found = await lookup(code);
    assert.equal(found.json.data.id, String(student.user_id));
    assert.notEqual(found.json.data.id, String(other.user_id));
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
