// Server/tests/driveCovers.test.js: book covers stored on (fake) Google Drive.
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { Author, Book, Category, Librarian, User } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";
import { handleCoverUpload } from "../middleware/coverUpload.js";
import { formatTopBorrowedRow } from "../services/bookService.js";
import { fakeDrive, driveError } from "./setup/fakeDrive.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
const ref = (b) => b.cover_image;
const idOf = (r) => r.slice("drive:".length);

test("book covers on Drive", async (t) => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(() => server.close());

  const stamp = Date.now();
  const libUser = await User.create({
    first_name: "Cov", last_name: `Lib_${stamp}`, email: `cov_lib_${stamp}@prestar.edu`,
    password_hash: await bcrypt.hash("Password123!", 10), role: "Librarian", status: "Active", email_verified: true,
  });
  await Librarian.create({ user_id: libUser.user_id, employee_id: `COV-${stamp.toString().slice(-6)}` });
  const token = generateToken(libUser);
  const category = await Category.create({ category_name: `Drive Covers ${stamp}` });
  const author = await Author.create({ first_name: "Drive", last_name: `Cover${stamp}` });
  const titlePrefix = `AAA Drive Cover ${stamp}`;
  t.after(async () => {
    await Book.destroy({ where: { category_id: category.category_id } });
    await category.destroy();
    await author.destroy();
    await Librarian.destroy({ where: { user_id: libUser.user_id } });
    await User.destroy({ where: { user_id: libUser.user_id } });
  });

  fakeDrive.reset();
  const headers = { authorization: `Bearer ${token}` };
  const form = (fields, file) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, String(v));
    if (file) f.append("coverImage", new Blob([file.bytes], { type: file.type }), file.name || "c.png");
    return f;
  };
  const send = async (method, url, body, extra = {}) => {
    const isForm = body instanceof FormData;
    const res = await fetch(`${origin}${url}`, {
      method,
      headers: { ...headers, ...(body && !isForm ? { "content-type": "application/json" } : {}), ...extra },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) { /* not JSON */ }
    return { status: res.status, json, res };
  };
  let n = 0;
  const base = (extra = {}) => ({ title: `${titlePrefix} ${++n}`, authorIds: JSON.stringify([author.author_id]), categoryId: category.category_id, ...extra });
  const png = { bytes: PNG, type: "image/png" };
  const create = (file = png, extra = {}) => send("POST", "/api/books", form(base(extra), file));
  const covers = () => fakeDrive.filesIn("Covers");
  const reload = (id) => Book.findByPk(id);

  let book; // main book with a Drive cover
  await t.test("V1: create with a cover file stores it on Drive", async () => {
    const r = await create();
    assert.equal(r.status, 201);
    book = await reload(r.json.data.id);
    assert.match(book.cover_image, /^drive:[A-Za-z0-9_-]+$/);
    const file = fakeDrive.get(idOf(book.cover_image));
    assert.ok(file && covers().includes(file));
    assert.deepEqual(file.data, PNG);
    assert.equal(r.json.data.coverImageUrl, `/api/books/${book.book_id}/cover?v=${idOf(book.cover_image)}`);
  });

  await t.test("V2: SERVER_PUBLIC_URL prefixes the cover URL without a double slash", async () => {
    const prev = process.env.SERVER_PUBLIC_URL;
    process.env.SERVER_PUBLIC_URL = "https://api.example.com/";
    try {
      const r = await send("GET", `/api/books/${book.book_id}`);
      assert.equal(r.json.data.coverImageUrl, `https://api.example.com/api/books/${book.book_id}/cover?v=${idOf(book.cover_image)}`);
    } finally {
      if (prev === undefined) delete process.env.SERVER_PUBLIC_URL; else process.env.SERVER_PUBLIC_URL = prev;
    }
  });

  await t.test("V3: the cover is public with the right headers", async () => {
    const res = await fetch(`${origin}/api/books/${book.book_id}/cover?v=x`);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.match(res.headers.get("cache-control"), /immutable/);
    assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
  });

  await t.test("V4: external and missing covers", async () => {
    const ext = await Book.create({ title: `${titlePrefix} ext`, isbn: `EX${stamp}`.slice(0, 20), category_id: category.category_id, author_id: author.author_id, cover_image: "https://example.org/x.jpg" });
    const none = await Book.create({ title: `${titlePrefix} none`, isbn: `NO${stamp}`.slice(0, 20), category_id: category.category_id, author_id: author.author_id });
    assert.equal((await send("GET", `/api/books/${ext.book_id}`)).json.data.coverImageUrl, "https://example.org/x.jpg");
    assert.equal((await send("GET", `/api/books/${none.book_id}`)).json.data.coverImageUrl, null);
    // ext is the newest book with a cover, so the landing-page list (8 newest) must include it.
    assert.equal((await send("GET", `/api/books/covers`, null, {})).json.data.find((b) => b.id === String(ext.book_id))?.coverUrl, "https://example.org/x.jpg");
    assert.equal((await fetch(`${origin}/api/books/${ext.book_id}/cover`)).status, 404);
    assert.equal((await fetch(`${origin}/api/books/${none.book_id}/cover`)).status, 404);
    assert.equal((await fetch(`${origin}/api/books/abc/cover`)).status, 400);
    assert.equal((await fetch(`${origin}/api/books/999999999/cover`)).status, 404);
  });

  await t.test("V5: update with a new file replaces the Drive file", async () => {
    const old = idOf(book.cover_image);
    const r = await send("PATCH", `/api/books/${book.book_id}`, form({}, { bytes: JPEG, type: "image/jpeg", name: "c.jpg" }));
    assert.equal(r.status, 200);
    book = await reload(book.book_id);
    assert.equal(fakeDrive.get(old), undefined);
    assert.deepEqual(fakeDrive.get(idOf(book.cover_image)).data, JPEG);
  });

  await t.test("V6: update with a file but invalid data keeps the old cover", async () => {
    const before = ref(book);
    const count = covers().length;
    const r = await send("PATCH", `/api/books/${book.book_id}`, form({ categoryId: 999999999 }, png));
    assert.equal(r.status, 422);
    assert.equal(covers().length, count);
    assert.ok(fakeDrive.get(idOf(before)));
    assert.equal(ref(await reload(book.book_id)), before);
  });

  await t.test("V7: create with a file but unknown author leaves no file", async () => {
    const count = covers().length;
    const r = await send("POST", "/api/books", form({ title: `${titlePrefix} bad`, authorIds: "[999999999]", categoryId: category.category_id }, png));
    assert.equal(r.status, 422);
    assert.equal(covers().length, count);
  });

  await t.test("V8: sending back the received cover URL changes nothing", async () => {
    const before = ref(book);
    const rel = (await send("GET", `/api/books/${book.book_id}`)).json.data.coverImageUrl;
    for (const url of [rel, `${origin}${rel}`]) {
      const r = await send("PATCH", `/api/books/${book.book_id}`, { title: `${titlePrefix} kept`, coverImageUrl: url });
      assert.equal(r.status, 200);
      assert.equal(ref(await reload(book.book_id)), before);
      assert.ok(fakeDrive.get(idOf(before)));
    }
  });

  await t.test("V9: coverImageUrl null removes the cover and the Drive file", async () => {
    const r0 = await create();
    const b = await reload(r0.json.data.id);
    const r = await send("PATCH", `/api/books/${b.book_id}`, { coverImageUrl: null });
    assert.equal(r.status, 200);
    assert.equal((await reload(b.book_id)).cover_image, null);
    assert.equal(fakeDrive.get(idOf(b.cover_image)), undefined);
  });

  await t.test("V10: a pasted https URL replaces the Drive file", async () => {
    const b = await reload((await create()).json.data.id);
    const r = await send("PATCH", `/api/books/${b.book_id}`, { coverImageUrl: "https://example.org/new.jpg" });
    assert.equal(r.status, 200);
    assert.equal((await reload(b.book_id)).cover_image, "https://example.org/new.jpg");
    assert.equal(fakeDrive.get(idOf(b.cover_image)), undefined);
  });

  await t.test("V11: user-supplied drive: and other schemes are rejected", async () => {
    const corId = "CorFileId_1234567890ab";
    const before = ref(book);
    for (const bad of [`drive:${corId}`, "javascript:alert(1)", "/etc/passwd", "ftp://x"]) {
      const c = await send("POST", "/api/books", { title: `${titlePrefix} v11`, authorIds: [author.author_id], categoryId: category.category_id, coverImageUrl: bad });
      assert.equal(c.status, 400, bad);
      assert.equal(c.json.error, "Cover image must be an http(s) link.");
      const u = await send("PATCH", `/api/books/${book.book_id}`, { coverImageUrl: bad });
      assert.equal(u.status, 400, bad);
      const u2 = await send("PATCH", `/api/books/${book.book_id}`, { cover_image: bad });
      assert.equal(u2.status, 400, bad);
    }
    assert.equal(await Book.count({ where: { title: `${titlePrefix} v11` } }), 0);
    assert.equal(ref(await reload(book.book_id)), before);
  });

  await t.test("V12: Drive failures on create give 502 / 503 and no book", async () => {
    const title = `${titlePrefix} v12`;
    fakeDrive.failNext("create", driveError(500));
    const a = await send("POST", "/api/books", form(base({ title }), png));
    assert.equal(a.status, 502);
    assert.ok(a.json.error);
    fakeDrive.failNext("create", driveError(400, { error: "invalid_grant" }));
    const b = await send("POST", "/api/books", form(base({ title }), png));
    assert.equal(b.status, 503);
    assert.equal(await Book.count({ where: { title } }), 0);
  });

  await t.test("V13: cover download failures", async () => {
    const b = await reload((await create()).json.data.id);
    fakeDrive.failNext("get", driveError(500));
    assert.equal((await fetch(`${origin}/api/books/${b.book_id}/cover`)).status, 502);
    fakeDrive.items.delete(idOf(b.cover_image));
    assert.equal((await fetch(`${origin}/api/books/${b.book_id}/cover`)).status, 404);
    assert.equal((await fetch(`${origin}/api/books/${book.book_id}/cover`)).status, 200);
  });

  await t.test("V14: no drive: value leaks from any endpoint", async () => {
    const want = `/api/books/${book.book_id}/cover?v=${idOf(book.cover_image)}`;
    const title = (await reload(book.book_id)).title;
    const list = await send("GET", `/api/books?search=${encodeURIComponent(titlePrefix)}&limit=100`);
    const one = await send("GET", `/api/books/${book.book_id}`);
    const top = await send("GET", "/api/books/top?limit=50");
    const pub = await send("GET", "/api/books/covers");
    const shelf = await send("GET", `/api/shelf-locator/books?search=${encodeURIComponent(title)}`);
    for (const r of [list, one, top, pub, shelf]) {
      assert.equal(r.status, 200);
      assert.ok(!JSON.stringify(r.json).includes("drive:"));
    }
    const find = (rows) => (rows.data ?? rows.books ?? rows).find((b) => String(b.id ?? b.bookId) === String(book.book_id));
    assert.equal(find(list.json).coverImageUrl, want);
    assert.equal(one.json.data.coverImageUrl, want);
    // /top lists only borrowed books and this one has no loans: check the same serializer directly.
    assert.equal(formatTopBorrowedRow({ book_id: book.book_id, cover_image: book.cover_image }).coverImageUrl, want);
    assert.equal(find(shelf.json).coverImageUrl, want);
    // The landing page lists only the 8 newest covers: check it with a book created just now.
    const fresh = await reload((await create()).json.data.id);
    const pubNow = await send("GET", "/api/books/covers");
    assert.ok(!JSON.stringify(pubNow.json).includes("drive:"));
    assert.equal(pubNow.json.data.find((b) => b.id === String(fresh.book_id))?.coverUrl, `/api/books/${fresh.book_id}/cover?v=${idOf(fresh.cover_image)}`);
  });

  await t.test("V15: archived books still serve their cover", async () => {
    await book.update({ status: "Archived" });
    const res = await fetch(`${origin}/api/books/${book.book_id}/cover`);
    assert.equal(res.status, 200);
    await book.update({ status: "Active" });
  });

  await t.test("V16: upload limits still hold", async () => {
    const big = await send("POST", "/api/books", form(base(), { bytes: Buffer.alloc(5 * 1024 * 1024 + 10, 1), type: "image/png" }));
    assert.equal(big.status, 400);
    assert.match(big.json.error, /5MB/);
    const txt = await send("POST", "/api/books", form(base(), { bytes: Buffer.from("hello"), type: "text/plain", name: "a.txt" }));
    assert.equal(txt.status, 400);
    const req = { headers: { "content-type": "application/json" }, body: { title: "x" } };
    await new Promise((resolve) => handleCoverUpload(req, {}, resolve));
    assert.equal(req.file, undefined);
  });
});
