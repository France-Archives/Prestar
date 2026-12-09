// Server/utils/deskCode.js
// Stateless, signed QR code for a student's books: "<userB32>-<MAC6>-<P|R>-<id>-<id>..."
// P = pickup (borrow request ids), R = return (loan ids). There is no per-student code.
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

const KINDS = { PICKUP: "P", RETURN: "R" };

function mac(userId, window, kind, ids) {
  // Kind and ids are part of the signed text, so an edited code fails the check.
  const digest = crypto.createHmac("sha256", process.env.JWT_SECRET).update(`desk:${userId}:${window}:${KINDS[kind]}:${ids.join(",")}`).digest();
  return encode(digest.readUInt32BE(0) >>> 2, MAC_LENGTH); // first 30 bits
}

/** `kind` is "PICKUP" (borrow request ids) or "RETURN" (loan ids); `ids` is 1-10 distinct positive integers. */
export function issueDeskCode(userId, kind, ids, nowMs = Date.now()) {
  if (!KINDS[kind]) throw new Error("Unknown desk code kind");
  const window = Math.floor(nowMs / WINDOW_MS);
  const sorted = [...ids].map(Number).sort((a, b) => a - b);
  return {
    code: [encode(Number(userId)), mac(userId, window, kind, sorted), KINDS[kind], ...sorted.map((id) => encode(id))].join("-"),
    refreshAt: new Date((window + 1) * WINDOW_MS).toISOString(),
  };
}

const normalize = (t) => t.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");

/** `{ userId, kind, ids }` for a code of the current or previous 5-minute window, or null. Never throws. */
export function readDeskCodeDetails(input, nowMs = Date.now()) {
  try {
    if (typeof input !== "string" || !process.env.JWT_SECRET) return null;
    const [idPart, macPart, kindPart, ...picked] = input.split("-").map(normalize);
    const kind = Object.keys(KINDS).find((k) => KINDS[k] === kindPart);
    if (!kind || macPart.length !== MAC_LENGTH || picked.length < 1 || picked.length > 10) return null;
    if ([idPart, ...picked].some((p) => p.length < 1 || p.length > MAX_ID_LENGTH)) return null;
    const userId = decode(idPart);
    const ids = picked.map(decode);
    if (![userId, ...ids].every((n) => Number.isSafeInteger(n) && n >= 1) || new Set(ids).size !== ids.length) return null;
    ids.sort((a, b) => a - b);
    const given = Buffer.from(macPart);
    const window = Math.floor(nowMs / WINDOW_MS);
    // Both windows are always checked so the response time doesn't reveal which one matched.
    const ok = [window, window - 1].map((w) => crypto.timingSafeEqual(given, Buffer.from(mac(userId, w, kind, ids))));
    return ok[0] || ok[1] ? { userId, kind, ids } : null;
  } catch {
    return null;
  }
}
