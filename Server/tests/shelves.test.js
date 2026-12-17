// Server/tests/shelves.test.js
// The shelf list: add / rename / delete, and "pick from the list" on every path that sets a copy's shelf.
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { AuditLog, Author, Book, BookCopy, Category, Librarian, Shelf, Student, User, sequelize } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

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

test("shelf list: manage shelves and pick-from-list on every set-shelf path", async (t) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  t.after(() => server.close());

  const stamp = Date.now();
  const passwordHash = await bcrypt.hash("Password123!", 10);
  const libUser = await User.create({
    first_name: "Shelf", last_name: `Mgr_${stamp}`, email: `shelves_lib_${stamp}@prestar.edu`,
    password_hash: passwordHash, role: "Librarian", status: "Active", email_verified: true,
  });
  await Librarian.create({ user_id: libUser.user_id, employee_id: `SHV-${stamp.toString().slice(-6)}` });
  const lib = generateToken(libUser);
  const stuUser = await User.create({
    first_name: "Shelf", last_name: `Stu_${stamp}`, email: `shelves_stu_${stamp}@prestar.edu`,
    password_hash: passwordHash, role: "Student", status: "Active", email_verified: true,
  });
  await Student.create({ user_id: stuUser.user_id, student_number: `STU-SHV-${stamp.toString().slice(-6)}`, course: "BSCS", year_level: 2 });
  const stu = generateToken(stuUser);

  const category = await Category.create({ category_name: `Shelves Cat ${stamp}` });
  const author = await Author.create({ first_name: "Shelf", last_name: `Author${stamp}` });
  const book = await Book.create({
    title: `Shelves Book ${stamp}`, isbn: `SHV${stamp}`.slice(0, 20), category_id: category.category_id,
    author_id: author.author_id, status: "Active",
  });
  const mkCopy = (n, shelf_location = null) => BookCopy.create({
    book_id: book.book_id, accession_no: `SHV-${stamp}-${n}`, condition_status: "Good", status: "Available", shelf_location,
  });
  const shelfOf = async (copy) => (await BookCopy.findByPk(copy.copy_id)).shelf_location;
  const audits = (action, entityId) => AuditLog.count({ where: { action, entity_id: String(entityId), actor_user_id: libUser.user_id } });
  const list = async () => (await api("GET", "/shelf-locator/shelves", stu)).json;

  const nameA = `Aisle A ${stamp}`;
  let shelfA;

  await t.test("add: trims, returns 201 shape, shows in the list empty, is audited", async () => {
    const res = await api("POST", "/shelf-locator/shelves", lib, { name: `  ${nameA}  ` });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    shelfA = res.json.data;
    assert.deepEqual({ name: shelfA.name, copyCount: shelfA.copyCount }, { name: nameA, copyCount: 0 });
    assert.ok(Number.isInteger(shelfA.id));
    const row = (await list()).shelves.find((s) => s.id === shelfA.id);
    assert.ok(row, "new empty shelf is listed");
    assert.equal(row.name, nameA);
    assert.equal(row.shelfLocation, nameA);
    assert.equal(row.totalCopies, 0);
    assert.equal(await audits("SHELF_ADDED", shelfA.id), 1);
  });

  await t.test("add: duplicate ignoring case is 409; bad names are 400", async () => {
    const dup = await api("POST", "/shelf-locator/shelves", lib, { name: nameA.toUpperCase() });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error, "A shelf with this name already exists.");
    for (const name of ["", "   ", undefined, 5, "x".repeat(101)]) {
      assert.equal((await api("POST", "/shelf-locator/shelves", lib, { name })).status, 400, String(name));
    }
  });

  await t.test("a user without SHELF_MANAGE gets 403 on add, rename and delete", async () => {
    assert.equal((await api("POST", "/shelf-locator/shelves", stu, { name: `Nope ${stamp}` })).status, 403);
    assert.equal((await api("PATCH", `/shelf-locator/shelves/${shelfA.id}`, stu, { name: `Nope ${stamp}` })).status, 403);
    assert.equal((await api("DELETE", `/shelf-locator/shelves/${shelfA.id}`, stu)).status, 403);
    assert.equal((await Shelf.findByPk(shelfA.id)).name, nameA);
  });

  await t.test("every set-shelf path (return is in shelfLocatorFlow) rejects an unknown shelf and saves the list's spelling", async () => {
    const c1 = await mkCopy(1);
    const c2 = await mkCopy(2);
    const c3 = await mkCopy(3);
    const unknown = `Nowhere ${stamp}`;
    const lower = nameA.toLowerCase();

    // single copy: both mounts
    for (const url of [`/shelf-locator/copies/${c1.copy_id}`, `/books/copies/${c1.copy_id}/shelf-location`]) {
      const bad = await api("PATCH", url, lib, { shelfLocation: unknown });
      assert.equal(bad.status, 400);
      assert.equal(bad.json.error, "Choose a shelf from the list.");
    }
    assert.equal(await shelfOf(c1), null);
    assert.equal((await api("PATCH", `/shelf-locator/copies/${c1.copy_id}`, lib, { shelfLocation: ` ${lower} ` })).status, 200);
    assert.equal(await shelfOf(c1), nameA);
    assert.equal((await api("PATCH", `/shelf-locator/copies/${c1.copy_id}`, lib, { shelfLocation: "" })).status, 200);
    assert.equal(await shelfOf(c1), null, "clearing still works");

    // bulk by ids, bulk by book
    assert.equal((await api("PATCH", "/shelf-locator/bulk", lib, { copyIds: [c1.copy_id, c2.copy_id], shelfLocation: unknown })).status, 400);
    assert.equal((await api("PATCH", "/shelf-locator/bulk", lib, { bookId: book.book_id, shelfLocation: unknown })).status, 400);
    assert.equal(await shelfOf(c2), null);
    assert.equal((await api("PATCH", "/shelf-locator/bulk", lib, { copyIds: [c1.copy_id, c2.copy_id], shelfLocation: lower })).status, 200);
    assert.equal(await shelfOf(c1), nameA);
    assert.equal(await shelfOf(c2), nameA);

    // whole book
    assert.equal((await api("PATCH", `/shelf-locator/books/${book.book_id}`, lib, { shelfLocation: unknown })).status, 400);
    assert.equal((await api("PATCH", `/books/${book.book_id}/shelf-location`, lib, { shelfLocation: unknown })).status, 400);
    assert.equal((await api("PATCH", `/shelf-locator/books/${book.book_id}`, lib, { shelfLocation: lower })).status, 200);
    assert.equal(await shelfOf(c3), nameA);
    await BookCopy.update({ shelf_location: null }, { where: { book_id: book.book_id } });

    // add copies
    const before = await BookCopy.count({ where: { book_id: book.book_id } });
    assert.equal((await api("POST", `/books/${book.book_id}/copies`, lib, { count: 1, shelfLocation: unknown })).status, 400);
    assert.equal(await BookCopy.count({ where: { book_id: book.book_id } }), before, "nothing created");
    const added = await api("POST", `/books/${book.book_id}/copies`, lib, { count: 2, shelfLocation: lower });
    assert.equal(added.status, 201, JSON.stringify(added.json));
    assert.equal((await BookCopy.count({ where: { book_id: book.book_id, shelf_location: nameA } })), 2);
    const none = await api("POST", `/books/${book.book_id}/copies`, lib, { count: 1 });
    assert.equal(none.status, 201, "no shelf stays allowed");
    await BookCopy.update({ shelf_location: null }, { where: { book_id: book.book_id } });
  });

  await t.test("rename: moves the copies (case-insensitive match), keeps the count, is audited", async () => {
    const c1 = await mkCopy(11, nameA);
    const c2 = await mkCopy(12, nameA.toUpperCase());
    const other = await mkCopy(13, `Elsewhere ${stamp}`);
    const nameB = `Aisle B ${stamp}`;
    const res = await api("PATCH", `/shelf-locator/shelves/${shelfA.id}`, lib, { name: nameB });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(res.json.data, { id: shelfA.id, name: nameB, copyCount: 2 });
    assert.equal(await shelfOf(c1), nameB);
    assert.equal(await shelfOf(c2), nameB);
    assert.equal(await shelfOf(other), `Elsewhere ${stamp}`);
    assert.equal(await audits("SHELF_RENAMED", shelfA.id), 1);
    const row = (await list()).shelves.find((s) => s.id === shelfA.id);
    assert.equal(row.totalCopies, 2);
    // changing only the case of its own name is allowed
    const again = await api("PATCH", `/shelf-locator/shelves/${shelfA.id}`, lib, { name: nameB.toUpperCase() });
    assert.equal(again.status, 200);
    shelfA.name = nameB.toUpperCase();
    assert.equal(await shelfOf(c1), nameB.toUpperCase());
  });

  await t.test("rename to a duplicate is 409 and changes nothing; unknown id is 404", async () => {
    const nameC = `Aisle C ${stamp}`;
    const c = (await api("POST", "/shelf-locator/shelves", lib, { name: nameC })).json.data;
    const copy = await mkCopy(21, nameC);
    const res = await api("PATCH", `/shelf-locator/shelves/${c.id}`, lib, { name: shelfA.name.toLowerCase() });
    assert.equal(res.status, 409);
    assert.equal((await Shelf.findByPk(c.id)).name, nameC);
    assert.equal(await shelfOf(copy), nameC);
    assert.equal((await api("PATCH", "/shelf-locator/shelves/999999999", lib, { name: `Zed ${stamp}` })).status, 404);
    assert.equal((await api("PATCH", "/shelf-locator/shelves/abc", lib, { name: `Zed ${stamp}` })).status, 400);
    assert.equal((await api("PATCH", `/shelf-locator/shelves/${c.id}`, lib, { name: "  " })).status, 400);
  });

  await t.test("rename is atomic: a failing audit write rolls back the copies and the shelf", async (tt) => {
    const nameD = `Aisle D ${stamp}`;
    const d = (await api("POST", "/shelf-locator/shelves", lib, { name: nameD })).json.data;
    const copy = await mkCopy(31, nameD);
    const orig = AuditLog.create;
    tt.mock.method(AuditLog, "create", () => { throw new Error("audit down"); });
    const res = await api("PATCH", `/shelf-locator/shelves/${d.id}`, lib, { name: `Aisle D2 ${stamp}` });
    assert.equal(res.status, 500);
    tt.mock.restoreAll();
    assert.equal(AuditLog.create, orig);
    assert.equal((await Shelf.findByPk(d.id)).name, nameD);
    assert.equal(await shelfOf(copy), nameD);
  });

  await t.test("delete: empty ok (204, audited); with copies 409; unknown 404", async () => {
    const nameE = `Aisle E ${stamp}`;
    const e = (await api("POST", "/shelf-locator/shelves", lib, { name: nameE })).json.data;
    await mkCopy(41, nameE);
    await mkCopy(42, nameE);
    const full = await api("DELETE", `/shelf-locator/shelves/${e.id}`, lib);
    assert.equal(full.status, 409);
    assert.equal(full.json.error, "Move the 2 copies off this shelf first.");
    assert.ok(await Shelf.findByPk(e.id));
    await BookCopy.update({ shelf_location: null }, { where: { shelf_location: nameE } });
    assert.equal((await api("DELETE", `/shelf-locator/shelves/${e.id}`, lib)).status, 204);
    assert.equal(await Shelf.findByPk(e.id), null);
    assert.equal(await audits("SHELF_DELETED", e.id), 1);
    assert.equal((await api("DELETE", `/shelf-locator/shelves/${e.id}`, lib)).status, 404);
  });

  await t.test("GET lists shelves already used by copies (migration backfill) and keeps the existing fields", async () => {
    // the backfill statement of the migration, run on fresh legacy data
    const legacy = `Legacy ${stamp}`;
    await mkCopy(51, legacy);
    await mkCopy(52, legacy.toUpperCase());
    await mkCopy(53, `  ${legacy}  `);
    const { readFile } = await import("node:fs/promises");
    await sequelize.query(await readFile(new URL("../migrations/20261220_shelves.sql", import.meta.url), "utf8"));
    const rows = await Shelf.findAll({ where: sequelize.where(sequelize.fn("lower", sequelize.fn("btrim", sequelize.col("name"))), legacy.toLowerCase()) });
    assert.equal(rows.length, 1, "one row per spelling group");
    assert.equal(rows[0].name, legacy, "most common (trimmed) spelling wins");
    const body = await list();
    const row = body.shelves.find((s) => s.name === legacy);
    assert.equal(row.totalCopies, 3);
    assert.equal(row.distinctTitles, 1);
    assert.equal(typeof row.availableCopies, "number");
    assert.equal(body.totalShelves, body.shelves.length);
    assert.ok(body.unassigned && "totalCopies" in body.unassigned);
  });
});
