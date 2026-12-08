// Server/utils/coverUrl.js
import { parseDriveRef } from "./driveStorage.js";

// A cover link pointing back at this API (the edit form sends it back unchanged).
export const OWN_COVER_PATH = /\/books\/\d+\/cover(?:[?#]|$)/;

export function toCoverUrl(bookId, coverImage) {
  const fileId = parseDriveRef(coverImage);
  if (!fileId) return coverImage || null;
  const base = (process.env.SERVER_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  return `${base}/api/books/${bookId}/cover?v=${fileId}`;
}
