// Server/tests/securityHardening.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { sendOtpEmail, sendPasswordResetEmail } from "../services/gmailService.js";
import { sendVerificationEmail } from "../services/otpMailService.js";

test("dev mail fallback never logs the OTP code", async () => {
  const saved = { id: process.env.GMAIL_CLIENT_ID, env: process.env.NODE_ENV };
  const lines = [];
  const original = { warn: console.warn, log: console.log, error: console.error, info: console.info };
  for (const level of Object.keys(original)) console[level] = (...args) => lines.push(args.join(" "));
  try {
    delete process.env.GMAIL_CLIENT_ID;
    process.env.NODE_ENV = "development";
    await sendOtpEmail("someone@wmsu.edu.ph", "482913", "Ana");
    await sendPasswordResetEmail("someone@wmsu.edu.ph", "482914", "Ana");
    await sendVerificationEmail("someone@wmsu.edu.ph", "482915");
  } finally {
    Object.assign(console, original);
    process.env.GMAIL_CLIENT_ID = saved.id;
    process.env.NODE_ENV = saved.env;
  }
  assert.equal(lines.some((line) => /48291[345]/.test(line)), false, lines.join("\n"));
});
