// Server/tests/migrateToDrive.test.js: one-time move of legacy COR files and Supabase covers to (fake) Drive.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Author, Book, Category, Student, StudentVerification, User } from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { migrateToDrive } from "../scripts/migrateToDrive.js";
import { driveError, fakeDrive } from "./setup/fakeDrive.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const jpeg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), Buffer.from(`body-${n}`)]);
const BUCKET = "book-covers";

test("migrate to Drive", async (t) => {
  const stamp = Date.now();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prestar-mig-"));
  const corDir = path.join(root, "cor");
  fs.mkdirSync(corDir);
  const userIds = [];
  const bookIds = [];
  const term = await getOrCreateTermForDate(new Date());
  const category = await Category.create({ category_name: `Mig ${stamp}` });
  const author = await Author.create({ first_name: "Mig", last_name: `A${stamp}` });
  let n = 0;
  t.after(async () => {
    await StudentVerification.destroy({ where: { user_id: userIds } });
    await Student.destroy({ where: { user_id: userIds } });
    await User.destroy({ where: { user_id: userIds } });
    await Book.destroy({ where: { book_id: bookIds } });
    await category.destroy();
    await author.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });

  // A student row whose proof_file is `proof`; writes `bytes` to corDir/<file> when given.
  const mkCor = async (proof, file, bytes) => {
    n++;
    const u = await User.create({ first_name: "Mig", last_name: `S${n}`, email: `mig${n}_${stamp}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active", email_verified: true });
    userIds.push(u.user_id);
    await Student.create({ user_id: u.user_id, student_number: `${String(stamp).slice(-8)}${n}`.slice(-10), college: "CCS", course: "BSCS", year_level: 2 });
    if (file) fs.writeFileSync(path.join(corDir, file), bytes);
    return StudentVerification.create({ user_id: u.user_id, term_id: term.term_id, proof_file: proof });
  };
  const mkBook = async (cover) => {
    n++;
    const b = await Book.create({ title: `Mig ${stamp} ${n}`, isbn: `MG${stamp}${n}`.slice(0, 20), category_id: category.category_id, author_id: author.author_id, cover_image: cover });
    bookIds.push(b.book_id);
    return b;
  };
  const fakeSupabase = (files, { downloadError = false } = {}) => {
    const calls = { download: [], remove: [] };
    return {
      calls,
      storage: { from: (bucket) => ({
        download: async (p) => {
          calls.download.push([bucket, p]);
          if (downloadError || !files[p]) return { data: null, error: { message: "boom" } };
          return { data: new Blob([files[p]]), error: null };
        },
        remove: async (paths) => { calls.remove.push([bucket, paths]); return { error: null }; },
      }) },
    };
  };
  const run = (opts = {}) => migrateToDrive({ corDir, log: () => {}, userIds, bookIds, ...opts });
  const row = (r) => StudentVerification.findByPk(r.verification_id);
  const proofs = async () => (await StudentVerification.findAll({ where: { user_id: userIds }, order: [["verification_id", "ASC"]] })).map((r) => r.proof_file);
  const covers = async () => (await Book.findAll({ where: { book_id: bookIds }, order: [["book_id", "ASC"]] })).map((b) => b.cover_image);
  const onDisk = () => fs.readdirSync(corDir).sort();

  fakeDrive.reset();
  const bytesA = jpeg("a"), bytesB = PNG;
  const a = await mkCor("cor_a.jpg", "cor_a.jpg", bytesA);
  const b = await mkCor("cor_b.png", "cor_b.png", bytesB);
  const sbBytes = jpeg("cover");
  const cover = await mkBook(`https://x.supabase.co/storage/v1/object/public/${BUCKET}/covers/c1.jpg?t=1`);
  const sb = fakeSupabase({ "covers/c1.jpg": sbBytes });

  await t.test("M1: dry run counts and changes nothing", async () => {
    const proofBefore = await proofs(), coverBefore = await covers(), filesBefore = onDisk();
    const calls = fakeDrive.calls.length;
    const r = await run({ dryRun: true, supabase: sb });
    assert.equal(r.cor.wouldMigrate, 2);
    assert.equal(r.covers.wouldMigrate, 1);
    assert.equal(r.cor.migrated + r.covers.migrated, 0);
    assert.deepEqual(await proofs(), proofBefore);
    assert.deepEqual(await covers(), coverBefore);
    assert.equal(fakeDrive.calls.length, calls, "no Drive calls");
    assert.deepEqual(onDisk(), filesBefore);
    assert.deepEqual(sb.calls, { download: [], remove: [] });
  });

  await t.test("M2: real run moves COR rows, bytes identical, local files deleted", async () => {
    const r = await run({ supabase: null });
    assert.equal(r.cor.migrated, 2);
    const [pa, pb] = [(await row(a)).proof_file, (await row(b)).proof_file];
    assert.match(pa, /^drive:/);
    const files = fakeDrive.filesIn("COR");
    assert.deepEqual(files.find((f) => `drive:${f.id}` === pa).data, bytesA);
    assert.deepEqual(files.find((f) => `drive:${f.id}` === pb).data, bytesB);
    assert.equal(files.find((f) => `drive:${f.id}` === pa).name, "cor_a.jpg");
    assert.deepEqual(onDisk(), []);
  });

  await t.test("M5: second run does nothing and makes no uploads", async () => {
    const before = fakeDrive.calls.length;
    const r = await run({ supabase: null });
    assert.equal(r.cor.migrated + r.cor.wouldMigrate + r.cor.missing, 0);
    assert.equal(fakeDrive.calls.slice(before).filter((c) => c.method === "create").length, 0);
  });

  await t.test("M3: missing local file leaves the row alone", async () => {
    const m = await mkCor("cor_gone.jpg");
    const r = await run();
    assert.equal(r.cor.missing, 1);
    assert.equal((await row(m)).proof_file, "cor_gone.jpg");
  });

  await t.test("M4: bad bytes leave row and file alone", async () => {
    const bad = await mkCor("cor_bad.jpg", "cor_bad.jpg", Buffer.from("this is not an image"));
    const r = await run();
    assert.equal(r.cor.invalid, 1);
    assert.equal((await row(bad)).proof_file, "cor_bad.jpg");
    assert.ok(onDisk().includes("cor_bad.jpg"));
    await StudentVerification.destroy({ where: { verification_id: bad.verification_id } });
    fs.unlinkSync(path.join(corDir, "cor_bad.jpg"));
  });

  await t.test("M6: one upload fails, the others still migrate", async () => {
    const x = await mkCor("cor_x.jpg", "cor_x.jpg", jpeg("x"));
    const y = await mkCor("cor_y.jpg", "cor_y.jpg", jpeg("y"));
    const z = await mkCor("cor_z.jpg", "cor_z.jpg", jpeg("z"));
    fakeDrive.failNext("create", driveError(500, {}));
    const r = await run();
    assert.equal(r.cor.failed, 1);
    assert.equal(r.failed, 1);
    assert.equal(r.cor.migrated, 2);
    const rows = [await row(x), await row(y), await row(z)];
    const failedRow = rows.filter((v) => !v.proof_file.startsWith("drive:"));
    assert.equal(failedRow.length, 1);
    assert.deepEqual(onDisk().filter((f) => f !== "cor_gone.jpg"), [failedRow[0].proof_file]);
    // clean up so later runs stay quiet
    await StudentVerification.destroy({ where: { verification_id: failedRow[0].verification_id } });
    fs.unlinkSync(path.join(corDir, failedRow[0].proof_file));
  });

  await t.test("M7: row changed during upload keeps its new value, new Drive file deleted, local file kept", async () => {
    const r7 = await mkCor("cor_race.jpg", "cor_race.jpg", jpeg("race"));
    const before = fakeDrive.filesIn("COR").length;
    fakeDrive.onNextCreate(() => StudentVerification.update({ proof_file: "cor_new.jpg" }, { where: { verification_id: r7.verification_id } }));
    const r = await run();
    assert.equal(r.cor.skippedChanged, 1);
    assert.equal((await row(r7)).proof_file, "cor_new.jpg");
    assert.equal(fakeDrive.filesIn("COR").length, before);
    assert.ok(onDisk().includes("cor_race.jpg"));
    await StudentVerification.destroy({ where: { verification_id: r7.verification_id } });
    fs.unlinkSync(path.join(corDir, "cor_race.jpg"));
  });

  await t.test("M8: path traversal only reads the basename inside corDir", async () => {
    const sentinel = path.join(root, ".env");
    fs.writeFileSync(sentinel, "SECRET");
    const evil = await mkCor("../../../.env");
    const r = await run();
    assert.equal(r.cor.missing, 2); // cor_gone.jpg and this one
    assert.equal((await row(evil)).proof_file, "../../../.env");
    assert.equal(fs.readFileSync(sentinel, "utf8"), "SECRET");
    // and a basename that does exist in corDir is the only thing that could be read
    fs.writeFileSync(path.join(corDir, ".env"), jpeg("inside"));
    const r2 = await run();
    assert.equal(r2.cor.migrated, 1);
    assert.equal(fs.readFileSync(sentinel, "utf8"), "SECRET", "outside file survives");
    assert.ok(!fs.existsSync(path.join(corDir, ".env")));
  });

  await t.test("M9: Supabase cover moves to Drive Covers and is removed from Supabase", async () => {
    const r = await run({ supabase: sb });
    assert.equal(r.covers.migrated, 1);
    const ref = (await Book.findByPk(cover.book_id)).cover_image;
    assert.match(ref, /^drive:/);
    assert.deepEqual(fakeDrive.filesIn("Covers").find((f) => `drive:${f.id}` === ref).data, sbBytes);
    assert.deepEqual(sb.calls.remove, [[BUCKET, ["covers/c1.jpg"]]]);
  });

  await t.test("M10: external and other-bucket URLs are untouched", async () => {
    const e1 = await mkBook("https://example.org/pic.jpg");
    const e2 = await mkBook("https://x.supabase.co/storage/v1/object/public/other-bucket/covers/z.jpg");
    const sb2 = fakeSupabase({});
    const r = await run({ supabase: sb2 });
    assert.equal(r.covers.external, 2);
    assert.equal((await Book.findByPk(e1.book_id)).cover_image, "https://example.org/pic.jpg");
    assert.equal((await Book.findByPk(e2.book_id)).cover_image, e2.cover_image);
    assert.equal(sb2.calls.download.length, 0);
  });

  await t.test("M11: Supabase download error leaves the book alone", async () => {
    const url = `https://x.supabase.co/storage/v1/object/public/${BUCKET}/covers/c2.jpg`;
    const bk = await mkBook(url);
    const sb3 = fakeSupabase({}, { downloadError: true });
    const r = await run({ supabase: sb3 });
    assert.equal(r.covers.failed, 1);
    assert.equal(r.failed, 1);
    assert.equal((await Book.findByPk(bk.book_id)).cover_image, url);
    assert.equal(sb3.calls.remove.length, 0);
    await Book.destroy({ where: { book_id: bk.book_id } });
  });

  await t.test("M12: no Supabase client skips covers but still migrates CORs", async () => {
    const url = `https://x.supabase.co/storage/v1/object/public/${BUCKET}/covers/c3.jpg`;
    const bk = await mkBook(url);
    const c = await mkCor("cor_c.jpg", "cor_c.jpg", jpeg("c"));
    const r = await run({ supabase: null });
    assert.equal(r.covers.skippedNoSupabase, 1);
    assert.equal((await Book.findByPk(bk.book_id)).cover_image, url);
    assert.equal(r.cor.migrated, 1);
    assert.match((await row(c)).proof_file, /^drive:/);
  });

  await t.test("M13: unreferenced local file is reported and kept", async () => {
    fs.writeFileSync(path.join(corDir, "cor_orphan.jpg"), jpeg("o"));
    const r = await run();
    assert.ok(r.orphans.includes("cor_orphan.jpg"));
    assert.ok(fs.existsSync(path.join(corDir, "cor_orphan.jpg")));
  });
  await t.test("M14: a file shared by several rows is kept until the last row has moved", async () => {
    const shared = jpeg("shared");
    const r1 = await mkCor("cor_shared.jpg", "cor_shared.jpg", shared);
    const r2 = await mkCor("cor_shared.jpg");
    const b1 = await mkBook(`https://x.supabase.co/storage/v1/object/public/${BUCKET}/covers/shared.jpg`);
    const b2 = await mkBook(`https://x.supabase.co/storage/v1/object/public/${BUCKET}/covers/shared.jpg`);
    const sbShared = fakeSupabase({ "covers/shared.jpg": jpeg("cover-shared") });
    await run({ supabase: sbShared });
    for (const r of [r1, r2]) assert.match((await row(r)).proof_file, /^drive:/);
    for (const bk of [b1, b2]) assert.match((await Book.findByPk(bk.book_id)).cover_image, /^drive:/);
    assert.ok(!fs.existsSync(path.join(corDir, "cor_shared.jpg")), "deleted once both rows moved");
    assert.deepEqual(sbShared.calls.remove, [[BUCKET, ["covers/shared.jpg"]]], "removed once, after both books moved");
  });
  await t.test("M15: a cover URL with %20 downloads and removes the real file name (with the space)", async () => {
    const bk = await mkBook(`https://x.supabase.co/storage/v1/object/public/${BUCKET}/Clean%20code1.jpg`);
    const sbSpace = fakeSupabase({ "Clean code1.jpg": jpeg("space") });
    await run({ supabase: sbSpace });
    assert.match((await Book.findByPk(bk.book_id)).cover_image, /^drive:/);
    assert.deepEqual(sbSpace.calls.remove, [[BUCKET, ["Clean code1.jpg"]]]);
  });
});
