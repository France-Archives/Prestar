// The book form sends the author as typed text (authorName): reuse a matching author, else create one.
import test from "node:test";
import assert from "node:assert/strict";
import { Op } from "sequelize";
import { AuditLog, Author, Book, Category, Librarian, User } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

test("book form: author typed as text", async (t) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const stamp = Date.now();
  const lib = await User.create({ first_name: "Typed", last_name: `Lib_${stamp}`, email: `typed_lib_${stamp}@prestar.edu`, password_hash: "x", role: "Librarian", status: "Active", email_verified: true });
  await Librarian.create({ user_id: lib.user_id, employee_id: `TA-${String(stamp).slice(-6)}` });
  const token = generateToken(lib);
  const category = await Category.create({ category_name: `Typed ${stamp}` });
  const existing = await Author.create({ first_name: "Ursula K.", last_name: `Guin${stamp}` });
  const api = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const newBook = (extra) => api("POST", "/books", { title: `Typed Book ${stamp} ${Math.random()}`, categoryId: String(category.category_id), ...extra });
  const authorsNamed = (last) => Author.count({ where: { last_name: last } });

  t.after(async () => {
    const authorIds = (await Author.findAll({ where: { last_name: { [Op.like]: `%${stamp}` } } })).map((a) => a.author_id);
    await Book.destroy({ where: { category_id: category.category_id } });
    await AuditLog.destroy({ where: { actor_user_id: lib.user_id } });
    await Author.destroy({ where: { author_id: authorIds } });
    await category.destroy();
    await Librarian.destroy({ where: { user_id: lib.user_id } });
    await lib.destroy();
    server.close();
  });

  await t.test("TA1: an existing name (any case, extra spaces) reuses that author", async () => {
    const res = await newBook({ authorName: `  ursula   k.  GUIN${stamp} ` });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    assert.equal(String((await Book.findByPk(res.json.data.id)).author_id), String(existing.author_id));
    assert.equal(await authorsNamed(`Guin${stamp}`), 1);
  });

  await t.test("TA2: a new name creates the author (last word = surname) and audits it", async () => {
    const res = await newBook({ authorName: `Octavia E. Butler${stamp}` });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const author = await Author.findByPk((await Book.findByPk(res.json.data.id)).author_id);
    assert.equal(author.first_name, "Octavia E.");
    assert.equal(author.last_name, `Butler${stamp}`);
    assert.equal(await AuditLog.count({ where: { action: "AUTHOR_CREATED", entity_id: String(author.author_id) } }), 1);
    const again = await newBook({ authorName: `octavia e. butler${stamp}` });
    assert.equal(again.status, 201);
    assert.equal(await authorsNamed(`Butler${stamp}`), 1, "second book reuses it");
  });

  await t.test("TA3: a book that fails to save leaves no new author behind", async () => {
    const res = await newBook({ authorName: `Ghost Writer${stamp}`, title: "x".repeat(290) });
    assert.notEqual(res.status, 201);
    assert.equal(await authorsNamed(`Writer${stamp}`), 0);
  });

  await t.test("TA4: no author, or a blank one, is refused", async () => {
    assert.equal((await newBook({})).status, 422);
    assert.equal((await newBook({ authorName: "   " })).status, 422);
    assert.equal((await newBook({ authorName: "x".repeat(150) })).status, 400);
  });

  await t.test("TA5: editing a book with a typed name changes its author", async () => {
    const created = await newBook({ authorName: `Guin${stamp}` });
    assert.equal(created.status, 201);
    const res = await api("PATCH", `/books/${created.json.data.id}`, { authorName: `Ted Chiang${stamp}` });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const author = await Author.findByPk((await Book.findByPk(created.json.data.id)).author_id);
    assert.equal(author.last_name, `Chiang${stamp}`);
    assert.equal((await api("PATCH", `/books/${created.json.data.id}`, { authorName: "" })).status, 422);
  });
});
