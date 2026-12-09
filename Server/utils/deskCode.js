// Server/utils/deskCode.js
// Stateless, signed desk code a student shows at the library desk: "<userId base32>-<MAC>".
import crypto from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32
const WINDOW_MS = 5 * 60 * 1000;
const MAC_LENGTH = 6;
const MAX_ID_LENGTH = 8;

function encode(value, length = 0) {
  let out = "";
  let n = value;
  do {
    out = ALPHABET[n % 32] + out;
    n = Math.floor(n / 32);
  } while (n > 0);
  return out.padStart(length, "0");
}

function decode(text) {
  let n = 0;
  for (const ch of text) n = n * 32 + ALPHABET.indexOf(ch);
  return n;
}

function mac(userId, window, requestIds = []) {
  // Picked ids are part of the signed text, so an edited list fails the check.
  const picked = requestIds.length ? `:${requestIds.join(",")}` : "";
  const digest = crypto.createHmac("sha256", process.env.JWT_SECRET).update(`desk:${userId}:${window}${picked}`).digest();
  return encode(digest.readUInt32BE(0) >>> 2, MAC_LENGTH); // first 30 bits
}

export function issueDeskCode(userId, nowMs = Date.now(), requestIds = []) {
  const window = Math.floor(nowMs / WINDOW_MS);
  const ids = [...requestIds].map(Number).sort((a, b) => a - b);
  return {
    code: [encode(Number(userId)), mac(userId, window, ids), ...ids.map((id) => encode(id))].join("-"),
    refreshAt: new Date((window + 1) * WINDOW_MS).toISOString(),
  };
}

const normalize = (t) => t.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");

/** `{ userId, requestIds }` (requestIds is null for a plain code) for a code of the current or previous 5-minute window, or null. Never throws. */
export function readDeskCodeDetails(input, nowMs = Date.now()) {
  try {
    if (typeof input !== "string" || !process.env.JWT_SECRET) return null;
    const parts = input.split("-").map(normalize);
    let idPart;
    let macPart;
    let requestIds = null;
    if (parts.length > 2) {
      // Picked code: <id>-<mac>-<requestId>-<requestId>...
      [idPart, macPart] = parts;
      const picked = parts.slice(2);
      if (macPart.length !== MAC_LENGTH || picked.length < 2 || picked.length > 10) return null;
      if (picked.some((p) => p.length < 1 || p.length > MAX_ID_LENGTH)) return null;
      requestIds = picked.map(decode);
      if (requestIds.some((n) => !Number.isSafeInteger(n) || n < 1) || new Set(requestIds).size !== requestIds.length) return null;
      requestIds.sort((a, b) => a - b);
    } else {
      const text = parts.join("");
      idPart = text.slice(0, -MAC_LENGTH);
      macPart = text.slice(-MAC_LENGTH);
    }
    if (idPart.length < 1 || idPart.length > MAX_ID_LENGTH) return null;
    const userId = decode(idPart);
    if (!Number.isSafeInteger(userId) || userId < 1) return null;
    const given = Buffer.from(macPart);
    const window = Math.floor(nowMs / WINDOW_MS);
    // Both windows are always checked so the response time doesn't reveal which one matched.
    const ok = [window, window - 1].map((w) => crypto.timingSafeEqual(given, Buffer.from(mac(userId, w, requestIds || []))));
    return ok[0] || ok[1] ? { userId, requestIds } : null;
  } catch {
    return null;
  }
}

/** The user id a code was issued for, or null. Never throws. */
export function readDeskCode(input, nowMs = Date.now()) {
  return readDeskCodeDetails(input, nowMs)?.userId ?? null;
}
