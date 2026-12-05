// Server/tests/deskCode.test.js
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { issueDeskCode, readDeskCode } from "../utils/deskCode.js";

const W = 5 * 60 * 1000;
const NOW = 1_800_000_000_000 - (1_800_000_000_000 % W) + 90_000; // 90 s into a window
const SECRET = "desk-code-test-secret-0123456789abcdef";
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

describe("desk code", () => {
  let saved;
  beforeEach(() => { saved = process.env.JWT_SECRET; process.env.JWT_SECRET = SECRET; });
  afterEach(() => { process.env.JWT_SECRET = saved; });

  it("has the documented shape and round-trips", () => {
    const { code } = issueDeskCode(99, NOW);
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]+-[0-9A-HJKMNP-TV-Z]{6}$/);
    assert.equal(code.split("-")[0], "33"); // 99 = 3*32 + 3
    assert.equal(readDeskCode(code, NOW), 99);
    assert.equal(readDeskCode(issueDeskCode(123456789, NOW).code, NOW), 123456789);
  });

  it("is valid for the next window, expired two windows later", () => {
    const { code } = issueDeskCode(7, NOW);
    assert.equal(readDeskCode(code, NOW + W), 7);
    assert.equal(readDeskCode(code, NOW + 2 * W), null);
  });

  it("issued 1 ms before a window boundary is still valid 5 minutes later", () => {
    const boundary = NOW - (NOW % W) + W;
    const { code } = issueDeskCode(7, boundary - 1);
    assert.equal(readDeskCode(code, boundary - 1 + W), 7);
  });

  it("refreshAt is the start of the next window and in the future", () => {
    const { refreshAt } = issueDeskCode(7, NOW);
    assert.equal(new Date(refreshAt).getTime(), NOW - (NOW % W) + W);
    assert.ok(new Date(refreshAt).getTime() > NOW);
  });

  it("rejects a tampered MAC and another user's id with the same MAC", () => {
    const { code } = issueDeskCode(42, NOW);
    const [id, mac] = code.split("-");
    for (let i = 0; i < mac.length; i += 1) {
      const swap = ALPHABET[(ALPHABET.indexOf(mac[i]) + 1) % 32];
      assert.equal(readDeskCode(`${id}-${mac.slice(0, i)}${swap}${mac.slice(i + 1)}`, NOW), null);
    }
    assert.equal(readDeskCode(`${issueDeskCode(43, NOW).code.split("-")[0]}-${mac}`, NOW), null);
  });

  it("forgives case, spaces, a missing dash, scanner newlines and look-alike characters", () => {
    // Find a user whose code contains 0 and 1 so the look-alike cases are real.
    let userId = 1;
    let code;
    do { userId += 1; code = issueDeskCode(userId, NOW).code; } while (!/0/.test(code) || !/1/.test(code));
    const variants = [
      code.toLowerCase(), ` ${code.replace("-", " - ")}\n`, code.replace("-", ""), `${code}\n`, `${code}\r\n`,
      code.replace(/0/g, "O"), code.replace(/1/g, "I"), code.replace(/1/g, "l"), code.toLowerCase().replace(/0/g, "o"),
    ];
    for (const v of variants) assert.equal(readDeskCode(v, NOW), userId, JSON.stringify(v));
  });

  it("returns null for garbage and never throws", () => {
    const garbage = ["", "   ", "-", "ABC", "ABCDEF", "A".repeat(1000), "../../etc", "'; DROP TABLE users;--",
      "\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}", "ñandú-日本語", null, undefined, 123456789, {}, [], NaN];
    for (const g of garbage) assert.equal(readDeskCode(g, NOW), null, String(g));
  });

  it("rejects ids longer than 8 characters and id 0", () => {
    assert.equal(readDeskCode("123456789-ABCDEF", NOW), null);
    assert.equal(readDeskCode("0-ABCDEF", NOW), null);
    // A valid MAC over a 9-char id would still be refused.
    assert.equal(readDeskCode(`${"Z".repeat(9)}-${issueDeskCode(1, NOW).code.split("-")[1]}`, NOW), null);
  });

  it("dies when the secret rotates or is missing", () => {
    const { code } = issueDeskCode(7, NOW);
    process.env.JWT_SECRET = "another-secret-0123456789abcdef012345";
    assert.equal(readDeskCode(code, NOW), null);
    delete process.env.JWT_SECRET;
    assert.equal(readDeskCode(code, NOW), null);
  });

  it("differs per user and per window", () => {
    assert.notEqual(issueDeskCode(7, NOW).code, issueDeskCode(8, NOW).code);
    assert.notEqual(issueDeskCode(7, NOW).code, issueDeskCode(7, NOW + W).code);
    assert.equal(issueDeskCode(7, NOW).code, issueDeskCode(7, NOW + 1000).code);
  });
});
