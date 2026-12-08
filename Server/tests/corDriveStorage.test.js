// Server/tests/corDriveStorage.test.js
// COR photos live on (fake) Google Drive: upload, streaming, replacement, failure and race handling.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AcademicTerm, Librarian, Notification, Student, StudentVerification, User } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { parseDriveRef } from "../utils/driveStorage.js";
import { driveError, fakeDrive } from "./setup/fakeDrive.js";
import app from "../app.js";

const CORS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../storage/cor");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), Buffer.from("jpeg-body-bytes")]);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const dataUrl = (buf, mime = "image/jpeg") => `data:${mime};base64,${buf.toString("base64")}`;

async function call(method, url, { token, body } = {}) {
  const server = app.listen(0);
  try {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    let payload = body;
    if (body && !(body instanceof FormData)) {
      payload = JSON.stringify(body);
      headers["content-type"] = "application/json";
    }
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers, body: payload });
    const buf = Buffer.from(await res.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString("utf8")); } catch {}
    return { status: res.status, headers: Object.fromEntries(res.headers.entries()), buf, json };
  } finally {
    server.close();
  }
}

const multipart = (buf, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([buf], { type }), name);
  return form;
};

test("COR photos on Drive", async (t) => {
  const stamp = Date.now();
  const made = [];
  const mkUser = async (role, tag) => {
    const u = await User.create({
      first_name: tag, last_name: "Drive", email: `${tag}_${stamp}@wmsu.edu.ph`, password_hash: "x",
      role, status: "Active", email_verified: true,
    });
    made.push(u.user_id);
    return { user: u, token: generateToken({ id: u.user_id, role }) };
  };
  const mkStudent = async (tag) => {
    const s = await mkUser("Student", tag);
    await Student.create({ user_id: s.user.user_id, student_number: `${tag.slice(2, 6)}${String(stamp).slice(-8)}`, college: "CCS", course: "BSCS", year_level: 2 });
    return s;
  };
  const staff = await mkUser("Librarian", "cdlib");
  await Librarian.create({ user_id: staff.user.user_id, employee_number: `L${stamp}` });
    await getOrCreateTermForDate(new Date());

  const post = (s, body) => call("POST", "/api/me/verifications", { token: s.token, body });
  const corFiles = () => fakeDrive.filesIn("COR").length;
  const idOf = (res) => parseDriveRef(res.json.proofFile);
  const diskListing = () => (fs.existsSync(CORS_DIR) ? fs.readdirSync(CORS_DIR).sort() : null);

  t.after(async () => {
    await StudentVerification.destroy({ where: { user_id: made } });
    await Notification.destroy({ where: { user_id: made } });
    await Student.destroy({ where: { user_id: made } });
    await Librarian.destroy({ where: { user_id: made } });
    await User.destroy({ where: { user_id: made } }).catch(() => {});
  });

  // One successful upload first so the Prestar/COR folders exist for the failNext("create") test.
  const warm = await mkStudent("cdwarm");
  assert.equal((await post(warm, { image: dataUrl(JPEG) })).status, 201);

  const owner = await mkStudent("cdowner");
  let ownerRes;

  await t.test("C1: multipart upload is stored on Drive with identical bytes and not on disk", async () => {
    const before = diskListing();
    ownerRes = await call("POST", "/api/me/verifications", { token: owner.token, body: multipart(JPEG, "image/jpeg", "cor.jpg") });
    assert.equal(ownerRes.status, 201);
    const row = await StudentVerification.findByPk(ownerRes.json.id);
    assert.match(row.proof_file, /^drive:/);
    assert.equal(row.proof_file, ownerRes.json.proofFile);
    const file = fakeDrive.filesIn("COR").find((f) => f.id === parseDriveRef(row.proof_file));
    assert.ok(file, "file is in the COR folder");
    assert.ok(Buffer.compare(file.data, JPEG) === 0, "identical bytes");
    assert.deepEqual(diskListing(), before, "nothing written to Server/storage/cor");
  });

  await t.test("C2: data-URL (camera) upload is stored on Drive with identical bytes", async () => {
    const s = await mkStudent("cdcam");
    const before = diskListing();
    const res = await post(s, { image: dataUrl(JPEG) });
    assert.equal(res.status, 201);
    const row = await StudentVerification.findByPk(res.json.id);
    assert.match(row.proof_file, /^drive:/);
    const file = fakeDrive.get(parseDriveRef(row.proof_file));
    assert.ok(file && fakeDrive.filesIn("COR").includes(file));
    assert.ok(Buffer.compare(file.data, JPEG) === 0);
    assert.deepEqual(diskListing(), before);
  });

  await t.test("C3: a PNG named x.jpg is stored and served as image/png", async () => {
    const s = await mkStudent("cdpng");
    const res = await call("POST", "/api/me/verifications", { token: s.token, body: multipart(PNG, "image/jpeg", "x.jpg") });
    assert.equal(res.status, 201);
    assert.ok(Buffer.compare(fakeDrive.get(idOf(res)).data, PNG) === 0);
    const doc = await call("GET", `/api/me/verifications/${res.json.id}/document`, { token: s.token });
    assert.equal(doc.status, 200);
    assert.equal(doc.headers["content-type"], "image/png");
  });

  await t.test("C4: text bytes named .jpg are rejected (multipart and data URL), nothing stored", async () => {
    const s = await mkStudent("cdtext");
    const before = fakeDrive.items.size;
    const text = Buffer.from("this is not an image at all");
    const a = await call("POST", "/api/me/verifications", { token: s.token, body: multipart(text, "image/jpeg", "x.jpg") });
    const b = await post(s, { image: dataUrl(text) });
    assert.equal(a.status, 400);
    assert.equal(b.status, 400);
    assert.equal(fakeDrive.items.size, before);
    assert.equal(await StudentVerification.count({ where: { user_id: s.user.user_id } }), 0);
  });

  await t.test("C5: a photo over 10 MB is rejected, nothing stored", async () => {
    const s = await mkStudent("cdbig");
    const before = fakeDrive.items.size;
    const big = Buffer.concat([JPEG, Buffer.alloc(10 * 1024 * 1024)]);
    const a = await call("POST", "/api/me/verifications", { token: s.token, body: multipart(big, "image/jpeg", "big.jpg") });
    const b = await post(s, { image: dataUrl(big) });
    assert.equal(a.status, 400);
    assert.equal(b.status, 400);
    assert.equal(fakeDrive.items.size, before);
  });

  await t.test("C6: staff stream the document with identical bytes and no-store caching", async () => {
    const res = await call("GET", `/api/staff/verifications/${ownerRes.json.id}/document`, { token: staff.token });
    assert.equal(res.status, 200);
    assert.ok(Buffer.compare(res.buf, JPEG) === 0);
    assert.match(res.headers["cache-control"], /no-store/);
    assert.equal(res.headers["content-type"], "image/jpeg");
    assert.match(res.headers["content-disposition"], /^inline; filename="cor-\d+\.jpg"$/);
  });

  await t.test("C7: owner 200, other student 403, no cookie 401, unknown id 404", async () => {
    const url = `/api/me/verifications/${ownerRes.json.id}/document`;
    const other = await mkStudent("cdother");
    const ok = await call("GET", url, { token: owner.token });
    assert.equal(ok.status, 200);
    assert.ok(Buffer.compare(ok.buf, JPEG) === 0);
    assert.equal((await call("GET", url, { token: other.token })).status, 403);
    assert.equal((await call("GET", url)).status, 401);
    assert.equal((await call("GET", "/api/me/verifications/999999999/document", { token: owner.token })).status, 404);
  });

  await t.test("C8: a file deleted from Drive behind our back gives a 404 and the server keeps working", async () => {
    const s = await mkStudent("cdgone");
    const up = await post(s, { image: dataUrl(JPEG) });
    fakeDrive.items.delete(idOf(up));
    const res = await call("GET", `/api/me/verifications/${up.json.id}/document`, { token: s.token });
    assert.equal(res.status, 404);
    assert.ok(res.json.error);
    assert.equal((await call("GET", `/api/me/verifications/${ownerRes.json.id}/document`, { token: owner.token })).status, 200);
  });

  await t.test("C9: Drive 500 gives 502, invalid_grant gives 503, and the server keeps working", async (t9) => {
    t9.mock.method(console, "error", () => {});
    const url = `/api/me/verifications/${ownerRes.json.id}/document`;
    fakeDrive.failNext("get", driveError(500));
    const a = await call("GET", url, { token: owner.token });
    assert.equal(a.status, 502);
    assert.ok(a.json.error);
    fakeDrive.failNext("get", driveError(400, { error: "invalid_grant" }));
    const b = await call("GET", url, { token: owner.token });
    assert.equal(b.status, 503);
    assert.ok(b.json.error);
    assert.equal((await call("GET", url, { token: owner.token })).status, 200);
  });

  await t.test("C10: re-upload while Pending replaces the Drive file", async () => {
    const s = await mkStudent("cdre");
    const first = await post(s, { image: dataUrl(JPEG) });
    const oldId = idOf(first);
    const second = await post(s, { image: dataUrl(PNG, "image/png") });
    assert.equal(second.status, 201);
    const newId = idOf(second);
    assert.notEqual(newId, oldId);
    assert.equal(fakeDrive.get(oldId), undefined, "old file deleted");
    assert.ok(Buffer.compare(fakeDrive.get(newId).data, PNG) === 0);
    const row = await StudentVerification.findByPk(first.json.id);
    assert.equal(row.proof_file, `drive:${newId}`);
  });

  await t.test("C11: re-upload when Approved is a 409 and uploads nothing", async () => {
    const s = await mkStudent("cdappr");
    const first = await post(s, { image: dataUrl(JPEG) });
    await StudentVerification.update({ status: "Approved", reviewed_by: staff.user.user_id, reviewed_at: new Date() }, { where: { verification_id: first.json.id } });
    const before = corFiles();
    const res = await post(s, { image: dataUrl(PNG, "image/png") });
    assert.equal(res.status, 409);
    assert.equal(corFiles(), before);
    assert.ok(fakeDrive.get(idOf(first)), "old file kept");
    assert.equal((await StudentVerification.findByPk(first.json.id)).proof_file, first.json.proofFile);
  });

  await t.test("C12: no active term is a 409 and uploads nothing", async () => {
    const s = await mkStudent("cdterm");
    const active = await AcademicTerm.findAll({ where: { status: "Active" } });
    await AcademicTerm.update({ status: "Upcoming" }, { where: { term_id: active.map((a) => a.term_id) } });
    try {
      const before = fakeDrive.items.size;
      const res = await post(s, { image: dataUrl(JPEG) });
      assert.equal(res.status, 409);
      assert.equal(fakeDrive.items.size, before);
    } finally {
      await AcademicTerm.update({ status: "Active" }, { where: { term_id: active.map((a) => a.term_id) } });
    }
  });

  await t.test("C13: a failed Drive upload is a 502, creates no row and leaves a Pending row alone", async (t13) => {
    t13.mock.method(console, "error", () => {});
    const fresh = await mkStudent("cdfail");
    fakeDrive.failNext("create", driveError(500));
    const a = await post(fresh, { image: dataUrl(JPEG) });
    assert.equal(a.status, 502);
    assert.ok(a.json.error);
    assert.equal(await StudentVerification.count({ where: { user_id: fresh.user.user_id } }), 0);

    const before = corFiles();
    fakeDrive.failNext("create", driveError(500));
    const b = await post(owner, { image: dataUrl(PNG, "image/png") });
    assert.equal(b.status, 502);
    assert.equal(corFiles(), before);
    assert.equal((await StudentVerification.findByPk(ownerRes.json.id)).proof_file, ownerRes.json.proofFile);
  });

  await t.test("C14: a DB failure after the upload deletes the Drive file", async (t14) => {
    const s = await mkStudent("cddb");
    const before = corFiles();
    t14.mock.method(StudentVerification, "create", async () => { throw new Error("db down"); });
    const res = await post(s, { image: dataUrl(JPEG) });
    assert.equal(res.status, 500);
    assert.equal(corFiles(), before);
  });

  await t.test("C15: a failed delete of the replaced file still gives 201 pointing at the new file", async (t15) => {
    t15.mock.method(console, "warn", () => {});
    const s = await mkStudent("cddel");
    const first = await post(s, { image: dataUrl(JPEG) });
    fakeDrive.failNext("delete", driveError(500));
    const second = await post(s, { image: dataUrl(PNG, "image/png") });
    assert.equal(second.status, 201);
    assert.equal((await StudentVerification.findByPk(first.json.id)).proof_file, second.json.proofFile);
    assert.ok(fakeDrive.get(idOf(second)));
  });

  await t.test("C16: legacy and malformed proof_file values are 404, not a crash or a disk read", async () => {
    const s = await mkStudent("cdlegacy");
    const row = await StudentVerification.create({
      user_id: s.user.user_id, term_id: (await AcademicTerm.findOne({ where: { status: "Active" } })).term_id,
      proof_file: "cor_1_1_abc.jpg", status: "Pending", submitted_at: new Date(),
    });
    const url = `/api/me/verifications/${row.verification_id}/document`;
    const legacy = await call("GET", url, { token: s.token });
    assert.equal(legacy.status, 404);
    assert.ok(legacy.json.error);
    await row.update({ proof_file: "drive:../../etc" });
    assert.equal((await call("GET", url, { token: s.token })).status, 404);
  });

  await t.test("C17: approved during the upload is a 409, the new file is deleted and the row is untouched", async () => {
    const s = await mkStudent("cdrace");
    const first = await post(s, { image: dataUrl(JPEG) });
    const row = await StudentVerification.findByPk(first.json.id);
    const before = corFiles();
    fakeDrive.onNextCreate(async () => {
      await row.update({ status: "Approved", reviewed_by: staff.user.user_id, reviewed_at: new Date() });
    });
    const res = await post(s, { image: dataUrl(PNG, "image/png") });
    assert.equal(res.status, 409);
    assert.equal(corFiles(), before, "the new Drive file was deleted");
    const after = await StudentVerification.findByPk(first.json.id);
    assert.equal(after.status, "Approved");
    assert.equal(after.proof_file, first.json.proofFile);
    assert.ok(fakeDrive.get(idOf(first)));
  });

  await t.test("C18: clients see originalFileName \"COR photo\", never a drive: string", async () => {
    const mine = await call("GET", "/api/me/verifications", { token: owner.token });
    assert.equal(mine.json[0].originalFileName, "COR photo");
    const detail = await call("GET", `/api/me/verifications/${ownerRes.json.id}`, { token: owner.token });
    assert.equal(detail.json.originalFileName, "COR photo");
    const staffDetail = await call("GET", `/api/staff/verifications/${ownerRes.json.id}`, { token: staff.token });
    assert.equal(staffDetail.json.originalFileName, "COR photo");
    const queue = await call("GET", "/api/staff/verifications?limit=500", { token: staff.token });
    assert.equal(queue.status, 200);
    const item = JSON.stringify(queue.json).includes(ownerRes.json.id) ? queue.json : null;
    assert.ok(item, "owner row is in the staff list");
    assert.ok(!/"originalFileName":"drive:/.test(JSON.stringify(queue.json)), "no drive: file name in the staff list");
  });
});
