// Server/services/avatarStorageService.js
// Profile photos live in the private Drive folder Prestar/Avatars; the DB keeps "drive:<fileId>".
import { deleteFromDrive, downloadFromDrive, parseDriveRef, toDriveRef, uploadToDrive } from "../utils/driveStorage.js";
import { detectFileSignature } from "../utils/fileStorage.js";

const AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Validates real image bytes, uploads them to Drive and returns the "drive:<id>" reference. */
export async function saveAvatarBuffer(buffer, userId) {
  const sig = detectFileSignature(buffer);
  if (!sig || !AVATAR_TYPES.has(sig.mimeType)) {
    const error = new Error("Invalid image file. Only JPEG, PNG, and WebP images are allowed.");
    error.status = 400;
    throw error;
  }
  const fileId = await uploadToDrive({ buffer, name: `avatar_${userId}_${Date.now()}${sig.ext}`, mimeType: sig.mimeType, folder: "Avatars" });
  return toDriveRef(fileId);
}

/** Deletes a stored avatar from Drive; anything else (e.g. an old local path) is ignored. Never throws. */
export async function deleteStoredAvatar(ref) {
  const fileId = parseDriveRef(ref);
  if (fileId) await deleteFromDrive(fileId);
}

/** The URL the client shows; ?v changes with every new photo so browsers can cache it forever. */
export function toAvatarUrl(userId, ref) {
  const fileId = parseDriveRef(ref);
  return fileId ? `/api/auth/avatar/${userId}?v=${fileId}` : null;
}

/** Image bytes + type for a stored avatar, or null when there is none. */
export async function loadAvatar(ref) {
  const fileId = parseDriveRef(ref);
  const buffer = fileId && await downloadFromDrive(fileId);
  const sig = buffer && detectFileSignature(buffer);
  return sig && AVATAR_TYPES.has(sig.mimeType) ? { buffer, mimeType: sig.mimeType } : null;
}
