// Server/tests/catalogManagement.test.js
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import {
  AuditLog,
  Author,
  Book,
  BookCopy,
  Category,
  Librarian,
  Reservation,
  Student,
  StudentVerification,
  User,
} from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";

let server;
let baseUrl;

async function api(method, url, token, body) {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

test("catalog management: copies, authors, categories, archived books", async (t) => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  t.after(() => server.close());

  const stamp = Date.now();
  const passwordHash = await bcrypt.hash("Password123!", 10);
  const libUser = await User.create({
    first_name: "Cat", last_name: `Lib_${stamp}`, email: `cat_lib_${stamp}@prestar.edu`,
    password_hash: passwordHash, role: "Librarian", status: "Active", email_verified: true,
  });
  await Librarian.create({ user_id: libUser.user_id, employee_id: `CAT-${stamp.toString().slice(-6)}` });
  const lib = generateToken(libUser);

  const term = await getOrCreateTermForDate(new Date());
  const stuUser = await User.create({
    first_name: "Cat", last_name: `Stu_${stamp}`, email: `cat_stu_${stamp}@prestar.edu`,
    password_hash: passwordHash, role: "Student", status: "Active", email_verified: true,
  });
  await Student.create({ user_id: stuUser.user_id, student_number: `STU-CAT-${stamp.toString().slice(-6)}`, course: "BSCS", year_level: 2 });
  await StudentVerification.create({
    user_id: stuUser.user_id, term_id: term.term_id, status: "Approved", proof_file: "https://example.com/p.pdf",
    valid_from: new Date(Date.now() - 86400000), valid_until: new Date(Date.now() + 30 * 86400000),
    reviewed_by: libUser.user_id, reviewed_at: new Date(),
  });
  const stu = generateToken(stuUser);

  const category = await Category.create({ category_name: `Cat Mgmt ${stamp}` });
  const otherCategory = await Category.create({ category_name: `Cat Other ${stamp}` });
  const author = await Author.create({ first_name: "Linked", last_name: `Author${stamp}` });
  const book = await Book.create({
    title: `Catalog Book ${stamp}`, isbn: `CAT${stamp}`.slice(0, 20), category_id: category.category_id,
    author_id: author.author_id, status: "Active",
  });
  const available = async (bookId) => (await api("GET", `/books/${bookId}`, lib)).json.data.availableCopies;
  const audits = (action, entityId) => AuditLog.count({ where: { action, entity_id: String(entityId), actor_user_id: libUser.user_id } });

  await t.test("adds copies with unique accession numbers and counts them as available", async () => {
    assert.equal((await api("POST", `/books/${book.book_id}/copies`, stu, { count: 1 })).status, 403);
    assert.equal((await api("POST", `/books/${book.book_id}/copies`, lib, { count: 0 })).status, 400);
    assert.equal((await api("POST", `/books/${book.book_id}/copies`, lib, { count: 51 })).status, 400);
    assert.equal((await api("POST", `/books/${book.book_id}/copies`, lib, { condition: "Shiny" })).status, 400);
    // The schema allows only Good and Damaged copies: other conditions are refused, not a 500.
    for (const condition of ["New", "Fair", "Unusable"]) {
      assert.equal((await api("POST", `/books/${book.book_id}/copies`, lib, { condition })).status, 400);
    }
    assert.equal((await api("POST", "/books/999999999/copies", lib, { count: 1 })).status, 404);

    const first = await api("POST", `/books/${book.book_id}/copies`, lib, { count: 2 });
    assert.equal(first.status, 201);
    const second = await api("POST", `/books/${book.book_id}/copies`, lib, {});
    assert.equal(second.status, 201);
    const numbers = [...first.json.data, ...second.json.data].map((c) => c.accessionNo);
    assert.equal(new Set(numbers).size, 3);
    assert.ok(numbers.every((n) => n.startsWith(`ACC-${book.book_id}-`)));
    assert.equal(await available(book.book_id), 3);
    assert.equal(await audits("COPIES_ADDED", book.book_id), 2);
  });

  await t.test("changes condition and status, withdraws permanently, refuses copies in circulation", async () => {
    const copies = await BookCopy.findAll({ where: { book_id: book.book_id }, order: [["copy_id", "ASC"]] });
    const toMaintenance = await api("PATCH", `/books/copies/${copies[0].copy_id}/status`, lib, { status: "MAINTENANCE", condition: "damaged" });
    assert.equal(toMaintenance.status, 200);
    assert.equal(toMaintenance.json.data.status, "Maintenance");
    assert.equal(toMaintenance.json.data.conditionStatus, "Damaged");
    assert.equal(await available(book.book_id), 2);

    const withdrawn = await api("PATCH", `/books/copies/${copies[1].copy_id}/status`, lib, { status: "Withdrawn" });
    assert.equal(withdrawn.status, 200);
    assert.equal(await available(book.book_id), 1);
    assert.equal(await audits("COPY_WITHDRAWN", copies[1].copy_id), 1);
    assert.equal((await api("PATCH", `/books/copies/${copies[1].copy_id}/status`, lib, { status: "Available" })).status, 409);
    assert.ok(await BookCopy.findByPk(copies[1].copy_id), "withdrawn copy row is kept");

    await copies[2].update({ status: "Reserved" });
    assert.equal((await api("PATCH", `/books/copies/${copies[2].copy_id}/status`, lib, { condition: "Damaged" })).status, 409);
    await copies[2].update({ status: "Borrowed" });
    assert.equal((await api("PATCH", `/books/copies/${copies[2].copy_id}/status`, lib, { status: "Maintenance" })).status, 409);

    assert.equal((await api("PATCH", `/books/copies/${copies[0].copy_id}/status`, lib, { status: "Borrowed" })).status, 400);
    assert.equal((await api("PATCH", `/books/copies/${copies[0].copy_id}/status`, lib, {})).status, 400);
    assert.equal((await api("PATCH", `/books/copies/${copies[0].copy_id}/status`, lib, { condition: "Fair" })).status, 400);
    assert.equal((await api("PATCH", `/books/copies/${copies[0].copy_id}/status`, stu, { status: "Available" })).status, 403);
    assert.equal((await api("PATCH", "/books/copies/999999999/status", lib, { status: "Available" })).status, 404);
  });

  await t.test("a copy back from maintenance serves the reservation queue", async () => {
    const queued = await Book.create({
      title: `Queued Book ${stamp}`, isbn: `CATQ${stamp}`.slice(0, 20), category_id: category.category_id,
      author_id: author.author_id, status: "Active",
    });
    const copy = await BookCopy.create({ book_id: queued.book_id, accession_no: `CATQ-${stamp}`, status: "Maintenance", condition_status: "Good" });
    const reservation = await Reservation.create({ user_id: stuUser.user_id, book_id: queued.book_id, status: "Waiting" });

    const res = await api("PATCH", `/books/copies/${copy.copy_id}/status`, lib, { status: "Available" });
    assert.equal(res.status, 200);
    await reservation.reload();
    assert.equal(reservation.status, "Ready");
    assert.equal((await copy.reload()).status, "Reserved");
  });

  await t.test("authors: create, rename, delete only when unused", async () => {
    const created = await api("POST", "/authors", lib, { name: "Ada King Lovelace" });
    assert.equal(created.status, 201);
    assert.equal(created.json.data.firstName, "Ada King");
    assert.equal(created.json.data.lastName, "Lovelace");
    const id = created.json.data.id;
    assert.equal((await api("POST", "/authors", lib, { name: "  " })).status, 400);
    assert.equal((await api("POST", "/authors", stu, { name: "Nope" })).status, 403);

    const renamed = await api("PATCH", `/authors/${id}`, lib, { name: "Augusta Ada Lovelace" });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.data.name, "Augusta Ada Lovelace");
    assert.equal((await api("PATCH", "/authors/999999999", lib, { name: "Ghost" })).status, 404);

    const blocked = await api("DELETE", `/authors/${author.author_id}`, lib);
    assert.equal(blocked.status, 409);
    assert.match(blocked.json.message, /linked to 2 books/);

    assert.equal((await api("DELETE", `/authors/${id}`, lib)).status, 204);
    assert.equal(await Author.findByPk(id), null);
    assert.equal(await audits("AUTHOR_DELETED", id), 1);
  });

  await t.test("categories: rename with unique names, delete only when unused (archived books count)", async () => {
    const duplicate = await api("PATCH", `/categories/${category.category_id}`, lib, { name: `cat other ${stamp}` });
    assert.equal(duplicate.status, 409);
    const renamed = await api("PATCH", `/categories/${category.category_id}`, lib, { name: `Cat Renamed ${stamp}` });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.data.name, `Cat Renamed ${stamp}`);
    // Renaming to its own name in another case is not a duplicate.
    assert.equal((await api("PATCH", `/categories/${category.category_id}`, lib, { name: `CAT RENAMED ${stamp}` })).status, 200);
    assert.equal((await api("PATCH", `/categories/${category.category_id}`, stu, { name: "x" })).status, 403);

    const archivedOnly = await Book.create({
      title: `Archived Only ${stamp}`, isbn: `CATA${stamp}`.slice(0, 20), category_id: otherCategory.category_id,
      author_id: author.author_id, status: "Archived",
    });
    assert.equal((await api("DELETE", `/categories/${otherCategory.category_id}`, lib)).status, 409);
    await archivedOnly.update({ category_id: category.category_id });
    assert.equal((await api("DELETE", `/categories/${otherCategory.category_id}`, lib)).status, 204);
    assert.equal(await Category.findByPk(otherCategory.category_id), null);
    assert.equal(await audits("CATEGORY_UPDATED", category.category_id), 2);
  });

  await t.test("archived books: list and restore", async () => {
    const shelved = await Book.create({
      title: `Shelved Book ${stamp}`, isbn: `CATS${stamp}`.slice(0, 20), category_id: category.category_id,
      author_id: author.author_id, status: "Active",
    });
    await BookCopy.create({ book_id: shelved.book_id, accession_no: `CATS-${stamp}`, status: "Available", condition_status: "Good" });
    assert.equal((await api("PATCH", `/books/${shelved.book_id}`, lib, { isArchived: true })).status, 200);

    assert.equal((await api("GET", `/books/archived?search=${stamp}`, stu)).status, 403);
    const list = await api("GET", `/books/archived?search=Shelved Book ${stamp}`, lib);
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.data.map((b) => b.id), [shelved.book_id]);
    assert.equal(list.json.data[0].isArchived, true);
    assert.equal((await api("GET", `/books?search=Shelved Book ${stamp}`, lib)).json.data.length, 0);

    const restored = await api("PATCH", `/books/${shelved.book_id}`, lib, { isArchived: false });
    assert.equal(restored.status, 200);
    assert.equal(restored.json.data.status, "Active");
    assert.equal(restored.json.data.availableCopies, 1, "copies are untouched by archive and restore");
    assert.equal((await api("GET", `/books/archived?search=Shelved Book ${stamp}`, lib)).json.data.length, 0);
    assert.equal(await audits("BOOK_ARCHIVED", shelved.book_id), 1);
    assert.equal(await audits("BOOK_RESTORED", shelved.book_id), 1);
  });
});
