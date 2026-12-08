// Server/tests/avatarUpload.test.js
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { access } from "node:fs/promises";
import path from "node:path";
import jwt from "jsonwebtoken";
import app from "../app.js";
import { User, sequelize } from "../models/index.js";
import { AVATAR_DIR, AVATAR_URL_PREFIX, deleteStoredAvatar } from "../services/avatarStorageService.js";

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

async function fileExists(fullPath) {
  try {
    await access(fullPath);
    return true;
  } catch {
    return false;
  }
}

describe("Profile Avatar Upload & Delete Endpoints", () => {
  let server;
  let base;
  let testUser;
  let token;
  const createdAvatarUrls = [];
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

    token = jwt.sign(
      { id: testUser.user_id, role: "Student", email: testUser.email, token_version: 0 },
      jwtSecret,
      { expiresIn: "1h" },
    );
  });

  after(async () => {
    for (const url of createdAvatarUrls) {
      await deleteStoredAvatar(url);
    }
    if (testUser) {
      await User.destroy({ where: { user_id: testUser.user_id } });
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

  it("4. Uploads valid avatar, serves it, exposes avatarUrl on GET /auth/me, and deletes old file on replace", async () => {
    const first = await postAvatar({
      buffer: VALID_PNG,
      filename: "photo.png",
      mimeType: "image/png",
    });
    assert.equal(first.status, 200);
    const firstUrl = first.body.data?.avatarUrl;
    assert.ok(firstUrl && firstUrl.startsWith(AVATAR_URL_PREFIX) && firstUrl.endsWith(".png"));
    createdAvatarUrls.push(firstUrl);

    const firstFile = path.join(AVATAR_DIR, firstUrl.slice(AVATAR_URL_PREFIX.length));
    assert.equal(await fileExists(firstFile), true, "uploaded PNG should exist on disk");

    // GET /api/auth/me returns avatarUrl
    const meRes = await fetch(`${base}/api/auth/me`, {
      headers: { Cookie: `auth_token=${token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.data.avatarUrl, firstUrl);

    // Static serving returns the file
    const staticRes = await fetch(`${base}${firstUrl}`);
    assert.equal(staticRes.status, 200);

    // Replace with WebP -> old PNG must be deleted
    const second = await postAvatar({
      buffer: VALID_WEBP,
      filename: "photo.webp",
      mimeType: "image/webp",
    });
    assert.equal(second.status, 200);
    const secondUrl = second.body.data?.avatarUrl;
    assert.ok(secondUrl && secondUrl.startsWith(AVATAR_URL_PREFIX) && secondUrl.endsWith(".webp"));
    assert.notEqual(secondUrl, firstUrl);
    createdAvatarUrls.push(secondUrl);

    const secondFile = path.join(AVATAR_DIR, secondUrl.slice(AVATAR_URL_PREFIX.length));
    assert.equal(await fileExists(secondFile), true, "replacement WebP should exist on disk");
    assert.equal(await fileExists(firstFile), false, "previous avatar file should be deleted on replace");
  });

  it("5. Deletes avatar via DELETE /api/auth/me/avatar, clears DB column, and removes file", async () => {
    const meBefore = await fetch(`${base}/api/auth/me`, {
      headers: { Cookie: `auth_token=${token}` },
    }).then((r) => r.json());
    const activeUrl = meBefore.data.avatarUrl;
    assert.ok(activeUrl, "user should currently have an avatar");
    const activeFile = path.join(AVATAR_DIR, activeUrl.slice(AVATAR_URL_PREFIX.length));

    const delRes = await fetch(`${base}/api/auth/me/avatar`, {
      method: "DELETE",
      headers: { Cookie: `auth_token=${token}` },
    });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.data.avatarUrl, null);

    assert.equal(await fileExists(activeFile), false, "deleted avatar file should be removed from disk");

    const meAfter = await fetch(`${base}/api/auth/me`, {
      headers: { Cookie: `auth_token=${token}` },
    }).then((r) => r.json());
    assert.equal(meAfter.data.avatarUrl, null);
  });
});
