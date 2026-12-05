// GET /api/books/covers: the landing page's real covers, readable without signing in.
import test from "node:test";
import assert from "node:assert/strict";
import { Author, Book, Category } from "../models/index.js";
import app from "../app.js";

test("public covers", async (t) => {
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const stamp = Date.now();
  const author = await Author.create({ first_name: "Cover", last_name: `Author ${stamp}` });
  const category = await Category.create({ category_name: `Covers ${stamp}` });
  const make = ({ tag, ...fields }) => Book.create({ title: `Cover Book ${stamp} ${tag}`, isbn: `CV-${String(stamp).slice(-8)}-${tag}`, author_id: author.author_id, category_id: category.category_id, ...fields });
  const withCover = await make({ tag: "a", cover_image: "https://example.org/a.jpg" });
  const noCover = await make({ tag: "b", cover_image: null });
  const archived = await make({ tag: "c", cover_image: "https://example.org/c.jpg", status: "Archived" });

  t.after(async () => {
    await Book.destroy({ where: { book_id: [withCover.book_id, noCover.book_id, archived.book_id] } });
    await category.destroy();
    await author.destroy();
  });

  await t.test("works without a session and returns only title, author and cover", async () => {
    const res = await fetch(`${baseUrl}/api/books/covers`);
    assert.equal(res.status, 200);
    const { data } = await res.json();
    assert.ok(data.length <= 8);
    const mine = data.find((b) => b.id === String(withCover.book_id));
    assert.deepEqual(mine, { id: String(withCover.book_id), title: withCover.title, author: `Cover Author ${stamp}`, coverUrl: "https://example.org/a.jpg" });
    assert.ok(!data.some((b) => b.id === String(noCover.book_id)), "books without a cover are left out");
    assert.ok(!data.some((b) => b.id === String(archived.book_id)), "archived books are left out");
  });

  await t.test("the rest of /api/books still needs a session", async () => {
    assert.equal((await fetch(`${baseUrl}/api/books`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/books/${withCover.book_id}`)).status, 401);
  });
});
