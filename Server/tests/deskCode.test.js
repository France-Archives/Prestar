// Server/tests/deskCode.test.js
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { issueDeskCode, readDeskCodeDetails } from "../utils/deskCode.js";

const W = 5 * 60 * 1000;
const NOW = 1_800_000_000_000 - (1_800_000_000_000 % W) + 90_000; // 90 s into a window
const SECRET = "desk-code-test-secret-0123456789abcdef";
const P = "PICKUP";
const R = "RETURN";
const issue = (user, nowMs = NOW, ids = [1], kind = P) => issueDeskCode(user, kind, ids, nowMs);
const read = (code, nowMs = NOW) => readDeskCodeDetails(code, nowMs)?.userId ?? null;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

describe("desk code", () => {
  let saved;
  beforeEach(() => { saved = process.env.JWT_SECRET; process.env.JWT_SECRET = SECRET; });
  afterEach(() => { process.env.JWT_SECRET = saved; });

  it("has the documented shape and round-trips kind and ids", () => {
    const { code } = issue(99, NOW, [40, 5], P);
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]+-[0-9A-HJKMNP-TV-Z]{6}-P-5-18$/);
    assert.equal(code.split("-")[0], "33"); // 99 = 3*32 + 3
    assert.deepEqual(readDeskCodeDetails(code, NOW), { userId: 99, kind: P, ids: [5, 40] });
    assert.deepEqual(readDeskCodeDetails(issue(123456789, NOW, [7], R).code, NOW), { userId: 123456789, kind: R, ids: [7] });
    assert.match(issue(1, NOW, [1, 2, 3], R).code, /-R-1-2-3$/);
  });

  it("allows a single id and up to 10 ids; refuses duplicates, 0 and 11", () => {
    assert.equal(read(issue(7, NOW, [3]).code), 7);
    assert.equal(read(issue(7, NOW, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).code), 7);
    assert.equal(read(issue(7, NOW, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]).code), null);
    assert.equal(read(issue(7, NOW, [4, 4]).code), null);
    assert.equal(read(issue(7, NOW, [0]).code), null);
    assert.throws(() => issueDeskCode(7, "OTHER", [1], NOW));
  });

  it("a plain per-student code (no kind, no ids) is refused", () => {
    const { code } = issue(7, NOW, [3]);
    const [id, mac] = code.split("-");
    assert.equal(read(`${id}-${mac}`), null);
    assert.equal(read(`${id}${mac}`), null);
    assert.equal(read(`${id}-${mac}-P`), null);
    // A correctly signed code that names no books is refused too.
    assert.equal(read(issue(7, NOW, [], P).code), null);
    assert.equal(read(issue(7, NOW, [], R).code), null);
  });

  it("the kind cannot be swapped, ids cannot be edited", () => {
    const [id, mac, , ...ids] = issue(7, NOW, [3, 9]).code.split("-");
    assert.equal(read([id, mac, "R", ...ids].join("-")), null);
    assert.equal(read([id, mac, "P", ...ids, "A"].join("-")), null);
    assert.equal(read([id, mac, "P", ids[0], "B"].join("-")), null);
    assert.equal(read([id, mac, "P", ...ids].join("-")), 7);
  });

  it("is valid for the next window, expired two windows later", () => {
    const { code } = issue(7);
    assert.equal(read(code, NOW + W), 7);
    assert.equal(read(code, NOW + 2 * W), null);
  });

  it("issued 1 ms before a window boundary is still valid 5 minutes later", () => {
    const boundary = NOW - (NOW % W) + W;
    const { code } = issue(7, boundary - 1);
    assert.equal(read(code, boundary - 1 + W), 7);
  });

  it("refreshAt is the start of the next window and in the future", () => {
    const { refreshAt } = issue(7);
    assert.equal(new Date(refreshAt).getTime(), NOW - (NOW % W) + W);
    assert.ok(new Date(refreshAt).getTime() > NOW);
  });

  it("rejects a tampered MAC and another user's id with the same MAC", () => {
    const { code } = issue(42, NOW);
    const [id, mac, ...rest] = code.split("-");
    const tail = rest.join("-");
    for (let i = 0; i < mac.length; i += 1) {
      const swap = ALPHABET[(ALPHABET.indexOf(mac[i]) + 1) % 32];
      assert.equal(read(`${id}-${mac.slice(0, i)}${swap}${mac.slice(i + 1)}-${tail}`, NOW), null);
    }
    assert.equal(read(`${issue(43, NOW).code.split("-")[0]}-${mac}-${tail}`, NOW), null);
  });

  it("forgives case, spaces, scanner newlines and look-alike characters", () => {
    // Find a user whose code contains 0 and 1 so the look-alike cases are real.
    let userId = 1;
    let code;
    do { userId += 1; code = issue(userId, NOW).code; } while (!/0/.test(code) || !/1/.test(code));
    const variants = [
      code.toLowerCase(), ` ${code.replace("-", " - ")}\n`, `${code}\n`, `${code}\r\n`,
      code.replace(/0/g, "O"), code.replace(/1/g, "I"), code.replace(/1/g, "l"), code.toLowerCase().replace(/0/g, "o"),
    ];
    for (const v of variants) assert.equal(read(v, NOW), userId, JSON.stringify(v));
  });

  it("returns null for garbage and never throws", () => {
    const garbage = ["", "   ", "-", "ABC", "ABCDEF", "A".repeat(1000), "../../etc", "'; DROP TABLE users;--",
      "\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}", "ñandú-日本語", null, undefined, 123456789, {}, [], NaN];
    for (const g of garbage) assert.equal(read(g, NOW), null, String(g));
  });

  it("rejects ids longer than 8 characters and id 0", () => {
    assert.equal(read("123456789-ABCDEF-P-1", NOW), null);
    assert.equal(read("0-ABCDEF-P-1", NOW), null);
    // A valid MAC over a 9-char id would still be refused.
    assert.equal(read(`${"Z".repeat(9)}-${issue(1, NOW).code.split("-").slice(1).join("-")}`, NOW), null);
  });

  it("dies when the secret rotates or is missing", () => {
    const { code } = issue(7);
    process.env.JWT_SECRET = "another-secret-0123456789abcdef012345";
    assert.equal(read(code, NOW), null);
    delete process.env.JWT_SECRET;
    assert.equal(read(code, NOW), null);
  });

  it("differs per user and per window", () => {
    assert.notEqual(issue(7).code, issue(8).code);
    assert.notEqual(issue(7).code, issue(7, NOW + W).code);
    assert.equal(issue(7).code, issue(7, NOW + 1000).code);
  });
});
