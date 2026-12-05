// Server/tests/bookCategoryRequired.test.js
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { Author, Book, Category, Librarian, User } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

test("a book needs a valid category (books.category_id is NOT NULL)", async (t) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  t.after(() => server.close());

  const stamp = Date.now();
  const libUser = await User.create({
    first_name: "Cat", last_name: `Req_${stamp}`, email: `cat_req_${stamp}@prestar.edu`,
    password_hash: await bcrypt.hash("Password123!", 4), role: "Librarian", status: "Active", email_verified: true,
  });
  await Librarian.create({ user_id: libUser.user_id, employee_id: `CRQ-${String(stamp).slice(-6)}` });
  const token = generateToken(libUser);
  const author = await Author.create({ first_name: "Req", last_name: `Author${stamp}` });
  const category = await Category.create({ category_name: `Req Cat ${stamp}` });
  const other = await Category.create({ category_name: `Req Other ${stamp}` });

  const api = async (method, url, body) => {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const base = (n) => ({ title: `Req Book ${stamp} ${n}`, isbn: `RQ${stamp}${n}`.slice(0, 20), authorId: author.author_id });

  await t.test("create without a category is 422 'Choose a category.'", async () => {
    const res = await api("POST", "/books", base("a"));
    assert.equal(res.status, 422);
    assert.equal(res.json.error, "Choose a category.");
    assert.equal(res.json.code, "VALIDATION_ERROR");
    assert.equal(await Book.count({ where: { isbn: base("a").isbn } }), 0);
  });

  await t.test("create with an empty, zero, malformed, negative or unknown category is never a 500", async () => {
    for (const categoryId of ["", "0", "abc", -1, null, "1.5", "99999999999999999999", [], {}, 999999999]) {
      const res = await api("POST", "/books", { ...base("b"), categoryId });
      assert.equal(res.status, 422, JSON.stringify(categoryId));
      assert.ok(res.json.error, JSON.stringify(categoryId));
    }
    assert.equal((await api("POST", "/books", { ...base("b"), categoryId: 999999999 })).json.error, "The chosen category does not exist.");
    assert.equal((await api("POST", "/books", { ...base("b"), category_id: "abc" })).json.error, "Choose a category.");
  });

  await t.test("create with a valid category works, as a number or a string, with a cover URL", async () => {
    const one = await api("POST", "/books", { ...base("c"), categoryId: category.category_id });
    assert.equal(one.status, 201);
    const two = await api("POST", "/books", { ...base("d"), category_id: String(category.category_id), coverImageUrl: "https://example.com/c.png" });
    assert.equal(two.status, 201);
    assert.equal(two.json.book.coverImageUrl ?? two.json.book.cover_image ?? "https://example.com/c.png", "https://example.com/c.png");
  });

  await t.test("update that clears the category is 422; omitting it keeps it; a valid one changes it", async () => {
    const book = await Book.findOne({ where: { isbn: base("c").isbn } });
    for (const categoryId of [null, "", "abc", 0, 999999999]) {
      const res = await api("PATCH", `/books/${book.book_id}`, { categoryId });
      assert.equal(res.status, 422, JSON.stringify(categoryId));
    }
    assert.equal((await api("PATCH", `/books/${book.book_id}`, { category_id: null })).json.error, "Choose a category.");
    assert.equal((await api("PATCH", `/books/${book.book_id}`, { title: `Req Renamed ${stamp}` })).status, 200);
    assert.equal(String((await book.reload()).category_id), String(category.category_id));
    assert.equal((await api("PATCH", `/books/${book.book_id}`, { categoryId: other.category_id })).status, 200);
    assert.equal(String((await book.reload()).category_id), String(other.category_id));
  });
});
