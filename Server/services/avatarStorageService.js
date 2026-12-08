// Server/services/avatarStorageService.js
import crypto from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const AVATAR_URL_PREFIX = "/api/uploads/avatars/";
export const AVATAR_DIR = fileURLToPath(new URL("../uploads/avatars/", import.meta.url));

const SAFE_FILENAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

/**
 * Inspects file magic bytes to verify the buffer is a genuine JPEG, PNG, or WebP image.
 * Returns the canonical file extension ("jpg" | "png" | "webp") or null if unrecognized.
 */
export function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
    && buffer[4] === 0x0d
    && buffer[5] === 0x0a
    && buffer[6] === 0x1a
    && buffer[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF"
    && buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }

  return null;
}

/** Validates real image bytes and saves the avatar under a safe random filename. */
export async function saveAvatarBuffer(buffer) {
  const ext = detectImageExtension(buffer);
  if (!ext) {
    const error = new Error("Invalid image file. Only JPEG, PNG, and WebP images are allowed.");
    error.status = 400;
    throw error;
  }

  await mkdir(AVATAR_DIR, { recursive: true });
  const filename = `${crypto.randomBytes(16).toString("hex")}.${ext}`;
  const fullPath = path.join(AVATAR_DIR, filename);
  await writeFile(fullPath, buffer);

  return {
    filename,
    avatarUrl: `${AVATAR_URL_PREFIX}${filename}`,
  };
}

/** Safely deletes a previously stored local avatar file if it belongs to AVATAR_DIR. */
export async function deleteStoredAvatar(avatarUrl) {
  if (typeof avatarUrl !== "string" || !avatarUrl.startsWith(AVATAR_URL_PREFIX)) {
    return;
  }
  const filename = avatarUrl.slice(AVATAR_URL_PREFIX.length);
  if (!SAFE_FILENAME_RE.test(filename)) {
    return;
  }
  const fullPath = path.join(AVATAR_DIR, filename);
  try {
    await unlink(fullPath);
  } catch (err) {
    if (err?.code !== "ENOENT") {
      console.error("Failed to delete old avatar file:", err.message);
    }
  }
}
