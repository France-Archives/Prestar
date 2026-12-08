import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fakeDrive, driveError } from "./setup/fakeDrive.js";
import {
  toDriveRef, parseDriveRef, isDriveConfigured, setDriveClient,
  uploadToDrive, downloadFromDrive, deleteFromDrive,
} from "../utils/driveStorage.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const up = (buffer = PNG, folder = "COR") => uploadToDrive({ buffer, name: "x.png", mimeType: "image/png", folder });
const named = (n) => fakeDrive.folders().filter((f) => f.name === n);

beforeEach(() => {
  fakeDrive.reset();
  setDriveClient(fakeDrive);
});

test("D1: upload then download returns identical bytes, in folder COR", async () => {
  const big = randomBytes(2 * 1024 * 1024);
  for (const buf of [PNG, big]) {
    const id = await up(buf);
    assert.equal(parseDriveRef(toDriveRef(id)), id);
    assert.ok((await downloadFromDrive(id)).equals(buf));
    assert.equal(fakeDrive.get(id).data.length, buf.length);
  }
  assert.equal(fakeDrive.filesIn("COR").length, 2);
});

test("D2: first upload creates one Prestar (root) and one COR under it; second creates none", async () => {
  await up();
  const [prestar] = named("Prestar");
  const [cor] = named("COR");
  assert.equal(named("Prestar").length, 1);
  assert.equal(named("COR").length, 1);
  assert.deepEqual(prestar.parents, ["root"]);
  assert.deepEqual(cor.parents, [prestar.id]);
  await up();
  assert.equal(fakeDrive.folders().length, 2);
  assert.equal(fakeDrive.filesIn("COR").length, 2);
});

test("D3: 5 concurrent first uploads create one Prestar, one Covers, 5 files", async () => {
  await Promise.all(Array.from({ length: 5 }, () => up(PNG, "Covers")));
  assert.equal(named("Prestar").length, 1);
  assert.equal(named("Covers").length, 1);
  assert.equal(fakeDrive.filesIn("Covers").length, 5);
});

test("D4: pre-existing folders are reused", async () => {
  const mk = async (name, parent) => (await fakeDrive.files.create({
    requestBody: { name, mimeType: "application/vnd.google-apps.folder", parents: [parent] }, fields: "id",
  })).data.id;
  const p = await mk("Prestar", "root");
  const c = await mk("COR", p);
  const id = await up();
  assert.equal(fakeDrive.folders().length, 2);
  assert.deepEqual(fakeDrive.get(id).parents, [c]);
});

test("D5: folder lookup failure gives 502 and does not poison the cache", async () => {
  fakeDrive.failNext("list", driveError(500));
  await assert.rejects(up(), (e) => e.status === 502 && e.message === "Could not reach file storage. Please try again.");
  const id = await up();
  assert.ok(fakeDrive.get(id));
  assert.equal(named("Prestar").length, 1);
});

test("D6: download of unknown id is null; a 500 throws 502", async () => {
  assert.equal(await downloadFromDrive("nope123"), null);
  fakeDrive.failNext("get", driveError(500));
  await assert.rejects(downloadFromDrive("nope123"), (e) => e.status === 502);
});

test("D7: deleteFromDrive never throws", async () => {
  assert.equal(await deleteFromDrive("nope123"), false);
  const id = await up();
  fakeDrive.failNext("delete", driveError(500));
  assert.equal(await deleteFromDrive(id), false);
  assert.ok(fakeDrive.get(id));
  assert.equal(await deleteFromDrive(id), true);
  assert.equal(fakeDrive.get(id), undefined);
});

test("D8: invalid_grant gives 503, safe message and the refresh-token hint", async (t) => {
  const spy = t.mock.method(console, "error", () => {});
  fakeDrive.failNext("list", driveError(400, { error: "invalid_grant" }));
  await assert.rejects(up(), (e) => e.status === 503 && e.message === "File storage is unavailable right now. Please try again later.");
  assert.ok(spy.mock.calls.some((c) => c.arguments[0] === "[Drive] Google refused the refresh token (expired or revoked). Get a new one in the OAuth Playground and update GMAIL_REFRESH_TOKEN."));
  fakeDrive.failNext("get", driveError(401, {}));
  await assert.rejects(downloadFromDrive("abc"), (e) => e.status === 503);
});

test("D9: not configured gives 503", async () => {
  const keys = ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"];
  const saved = keys.map((k) => process.env[k]);
  keys.forEach((k) => { process.env[k] = ""; });
  try {
    setDriveClient(null);
    assert.equal(isDriveConfigured(), false);
    await assert.rejects(up(), (e) => e.status === 503 && e.message === "File storage is not configured on the server.");
  } finally {
    keys.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
    setDriveClient(fakeDrive);
  }
  assert.equal(isDriveConfigured(), true);
});

test("D10: parseDriveRef accepts only well-formed drive refs", () => {
  const good = "abcDEF_123-xyz";
  const cases = [
    [`drive:${good}`, good], [null, null], ["", null], ["drive:", null], ["drive:../../etc/passwd", null],
    ["drive:a b", null], ["cor_1_2_ab.jpg", null], ["https://x/y.jpg", null], [`drive:${"a".repeat(201)}`, null],
    [`drive:${"a".repeat(200)}`, "a".repeat(200)],
  ];
  for (const [input, want] of cases) assert.equal(parseDriveRef(input), want, String(input));
  assert.equal(toDriveRef(good), `drive:${good}`);
  assert.equal(parseDriveRef(toDriveRef(good)), good);
});

test("D11: size mismatch gives 502 and deletes the new file", async () => {
  await up(); // folders exist
  const orig = fakeDrive.files.create;
  fakeDrive.files.create = async (args) => {
    const res = await orig(args);
    return { data: { ...res.data, size: "1" } };
  };
  try {
    const before = fakeDrive.filesIn("COR").length;
    await assert.rejects(up(randomBytes(100)), (e) => e.status === 502);
    assert.equal(fakeDrive.filesIn("COR").length, before);
  } finally {
    fakeDrive.files.create = orig;
  }
});

test("D12: bad arguments reject with 500 and create nothing", async () => {
  await assert.rejects(up(PNG, "Other"), (e) => e.status === 500);
  await assert.rejects(up(Buffer.alloc(0)), (e) => e.status === 500);
  assert.equal(fakeDrive.calls.length, 0);
  assert.equal(fakeDrive.folders().length, 0);
});

test("D13: a folder deleted in Drive while the server runs is recreated on the next upload", async () => {
  await up();
  for (const f of fakeDrive.folders()) fakeDrive.items.delete(f.id);
  // The real Drive answers 404 when a parent folder no longer exists.
  const realCreate = fakeDrive.files.create;
  fakeDrive.files.create = async (args) => {
    if (args.requestBody.parents?.some((p) => p !== "root" && !fakeDrive.get(p))) throw driveError(404, { error: { code: 404 } });
    return realCreate(args);
  };
  try {
    const id = await up();
    assert.ok(fakeDrive.get(id));
    assert.equal(named("Prestar").length, 1);
    assert.equal(named("COR").length, 1);
  } finally {
    fakeDrive.files.create = realCreate;
  }
});
