// Server/tests/avatarUpload.test.js
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";
import app from "../app.js";
import { User, sequelize } from "../models/index.js";
import { fakeDrive, driveError } from "./setup/fakeDrive.js";
import { setDriveClient } from "../utils/driveStorage.js";

// Minimal valid 1x1 PNG (67 bytes)
const VALID_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
  + "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

// Minimal valid WebP header + VP8 chunk
const VALID_WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x1a, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
  Buffer.alloc(18, 0),
]);

describe("Profile Avatar Upload & Delete Endpoints", () => {
  let server;
  let base;
  let testUser;
  let token;
  let otherUser;
  const suffix = Date.now();
  const jwtSecret = process.env.JWT_SECRET || "prestar_jwt_dev_secret_2026";

  before(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, "127.0.0.1", () => {
        base = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    testUser = await User.create({
      first_name: "Avatar",
      last_name: `Tester_${suffix}`,
      email: `avatar_test_${suffix}@wmsu.edu.ph`,
      password_hash: "dummyhash123",
      role: "Student",
      status: "Active",
      email_verified: true,
    });

    fakeDrive.reset();
    setDriveClient(fakeDrive);
    otherUser = await User.create({
      first_name: "Other", last_name: `Viewer_${suffix}`, email: `avatar_other_${suffix}@wmsu.edu.ph`,
      password_hash: "dummyhash123", role: "Student", status: "Active", email_verified: true,
    });

    token = jwt.sign(
      { id: testUser.user_id, role: "Student", email: testUser.email, token_version: 0 },
      jwtSecret,
      { expiresIn: "1h" },
    );
  });

  after(async () => {
    if (testUser) {
      await User.destroy({ where: { user_id: [testUser.user_id, otherUser?.user_id].filter(Boolean) } });
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await sequelize.close();
  });

  async function postAvatar({ buffer, filename, mimeType, authCookie = `auth_token=${token}` }) {
    const form = new FormData();
    form.append("avatar", new Blob([buffer], { type: mimeType }), filename);
    const headers = authCookie ? { Cookie: authCookie } : {};
    const res = await fetch(`${base}/api/auth/me/avatar`, {
      method: "POST",
      headers,
      body: form,
    });
    const body = await res.json();
    return { status: res.status, body };
  }

  it("1. Rejects unauthenticated upload and delete with 401", async () => {
    const uploadRes = await postAvatar({
      buffer: VALID_PNG,
      filename: "avatar.png",
      mimeType: "image/png",
      authCookie: null,
    });
    assert.equal(uploadRes.status, 401);

    const deleteRes = await fetch(`${base}/api/auth/me/avatar`, { method: "DELETE" });
    assert.equal(deleteRes.status, 401);
  });

  it("2. Rejects wrong MIME type and spoofed non-image bytes with 400", async () => {
    const textRes = await postAvatar({
      buffer: Buffer.from("not an image at all"),
      filename: "notes.txt",
      mimeType: "text/plain",
    });
    assert.equal(textRes.status, 400);

    const spoofedRes = await postAvatar({
      buffer: Buffer.from("this is fake jpeg content"),
      filename: "fake.jpg",
      mimeType: "image/jpeg",
    });
    assert.equal(spoofedRes.status, 400);
  });

  it("3. Rejects files larger than 2 MB with 400", async () => {
    const oversized = Buffer.concat([VALID_PNG, Buffer.alloc(2 * 1024 * 1024 + 1024, 0)]);
    const res = await postAvatar({
      buffer: oversized,
      filename: "huge.png",
      mimeType: "image/png",
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /2 MB/i);
  });

  it("4. Uploads to Drive Prestar/Avatars, serves it through the API, and deletes the old photo on replace", async () => {
    const first = await postAvatar({ buffer: VALID_PNG, filename: "photo.png", mimeType: "image/png" });
    assert.equal(first.status, 200);
    const firstUrl = first.body.data?.avatarUrl;
    assert.match(firstUrl, new RegExp(`^/api/auth/avatar/${testUser.user_id}\\?v=[A-Za-z0-9_-]+$`));
    const firstId = firstUrl.split("?v=")[1];
    assert.equal(fakeDrive.filesIn("Avatars").length, 1);
    assert.ok(fakeDrive.get(firstId), "file is on Drive");
    assert.equal((await User.findByPk(testUser.user_id)).avatar_url, `drive:${firstId}`);

    const meBody = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: `auth_token=${token}` } })).json();
    assert.equal(meBody.data.avatarUrl, firstUrl);

    const img = await fetch(`${base}${firstUrl}`, { headers: { Cookie: `auth_token=${token}` } });
    assert.equal(img.status, 200);
    assert.equal(img.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), VALID_PNG);

    const second = await postAvatar({ buffer: VALID_WEBP, filename: "photo.webp", mimeType: "image/webp" });
    assert.equal(second.status, 200);
    const secondId = second.body.data.avatarUrl.split("?v=")[1];
    assert.notEqual(secondId, firstId);
    assert.ok(fakeDrive.get(secondId), "replacement is on Drive");
    assert.equal(fakeDrive.get(firstId), undefined, "previous photo deleted from Drive");
    assert.equal(fakeDrive.filesIn("Avatars").length, 1);
  });

  it("5. The photo needs a signed-in user; another signed-in user can see it; unknown users get 404", async () => {
    const url = (await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: `auth_token=${token}` } })).json()).data.avatarUrl;
    assert.equal((await fetch(`${base}${url}`)).status, 401);
    const otherToken = jwt.sign({ id: otherUser.user_id, role: "Student", email: otherUser.email, token_version: 0 }, jwtSecret, { expiresIn: "1h" });
    assert.equal((await fetch(`${base}${url}`, { headers: { Cookie: `auth_token=${otherToken}` } })).status, 200);
    for (const id of [otherUser.user_id, 999999999, "abc"]) {
      assert.equal((await fetch(`${base}/api/auth/avatar/${id}`, { headers: { Cookie: `auth_token=${token}` } })).status, 404);
    }
  });

  it("6. Drive down or token expired: 503, the old photo is kept", async () => {
    const before = (await User.findByPk(testUser.user_id)).avatar_url;
    fakeDrive.failNext("create", driveError(400, { error: "invalid_grant" }));
    const res = await postAvatar({ buffer: VALID_PNG, filename: "p.png", mimeType: "image/png" });
    assert.equal(res.status, 503);
    assert.equal((await User.findByPk(testUser.user_id)).avatar_url, before);
    assert.ok(fakeDrive.get(before.slice("drive:".length)), "old photo still on Drive");
  });

  it("7. If saving to the database fails, the new Drive file is removed and the old photo kept", async (t) => {
    const before = (await User.findByPk(testUser.user_id)).avatar_url;
    const count = fakeDrive.filesIn("Avatars").length;
    t.mock.method(User.prototype, "update", async () => { throw new Error("db down"); });
    const res = await postAvatar({ buffer: VALID_PNG, filename: "p.png", mimeType: "image/png" });
    t.mock.restoreAll();
    assert.equal(res.status, 500);
    assert.equal(fakeDrive.filesIn("Avatars").length, count, "orphan upload removed");
    assert.equal((await User.findByPk(testUser.user_id)).avatar_url, before);
  });

  it("8. Deletes the photo: Drive file removed, column cleared, URL 404s", async () => {
    const activeUrl = (await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: `auth_token=${token}` } })).json()).data.avatarUrl;
    const activeId = activeUrl.split("?v=")[1];
    const delRes = await fetch(`${base}/api/auth/me/avatar`, { method: "DELETE", headers: { Cookie: `auth_token=${token}` } });
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).data.avatarUrl, null);
    assert.equal(fakeDrive.get(activeId), undefined);
    assert.equal((await User.findByPk(testUser.user_id)).avatar_url, null);
    assert.equal((await fetch(`${base}${activeUrl}`, { headers: { Cookie: `auth_token=${token}` } })).status, 404);
    const meAfter = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: `auth_token=${token}` } })).json();
    assert.equal(meAfter.data.avatarUrl, null);
  });

  it("9. An old local-disk value is shown as no photo", async () => {
    await User.update({ avatar_url: "/api/uploads/avatars/0123456789abcdef0123456789abcdef.png" }, { where: { user_id: testUser.user_id } });
    const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: `auth_token=${token}` } })).json();
    assert.equal(me.data.avatarUrl, null);
    await User.update({ avatar_url: null }, { where: { user_id: testUser.user_id } });
  });
});
