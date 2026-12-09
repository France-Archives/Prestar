// Server/tests/securityHardening.test.js
import test, { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import app from "../app.js";
import { AcademicTerm, EmailOtp, Student, StudentVerification, User } from "../models/index.js";
import { sendOtpEmail, sendPasswordResetEmail } from "../services/gmailService.js";
import { sendVerificationEmail } from "../services/otpMailService.js";
import { requestPasswordReset, verifyAndResetPassword, verifyResetCode } from "../services/passwordResetService.js";
import { passwordPolicyError } from "../validators/authValidator.js";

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

describe("auth hardening (token version, lockout, reset)", () => {
  let server;
  let base;
  const stamp = Date.now();
  const users = [];
  let ipCounter = 0;

  async function makeUser(label, password = "Secret123", role = "Student") {
    const user = await User.create({
      first_name: "Sec",
      last_name: `Hardening_${stamp}`,
      email: `sec_${label}_${stamp}@wmsu.edu.ph`,
      password_hash: await bcrypt.hash(password, 4),
      role,
      status: "Active",
      email_verified: true,
    });
    users.push(user);
    return user;
  }

  // Each test logs in from its own address (trust proxy = 1) so the per-IP login limiter stays out of the way.
  function freshLogin() {
    const ip = `203.0.113.${++ipCounter}`;
    return (email, password) => fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      body: JSON.stringify({ email, password }),
    });
  }
  const cookieOf = (res) => res.headers.get("set-cookie").split(";")[0];
  const me = (headers) => fetch(`${base}/api/auth/me`, { headers });

  before(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, "127.0.0.1", () => {
        base = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await EmailOtp.destroy({ where: { email: users.map((u) => u.email) } });
    await User.destroy({ where: { user_id: users.map((u) => u.user_id) } });
    server.close();
  });

  it("trusts one proxy hop by default", () => {
    assert.equal(app.get("trust proxy"), 1);
  });

  it("keeps tokens without a version claim (issued before the migration) valid", async () => {
    const user = await makeUser("legacy");
    const legacy = jwt.sign({ id: user.user_id, role: "Student", email: user.email }, process.env.JWT_SECRET, { expiresIn: "1h" });
    assert.equal((await me({ Authorization: `Bearer ${legacy}` })).status, 200);
  });

  it("a password reset logs out sessions issued before it", async () => {
    const login = freshLogin();
    const user = await makeUser("reset");
    const first = await login(user.email, "Secret123");
    assert.equal(first.status, 200);
    const oldCookie = cookieOf(first);
    assert.equal((await me({ Cookie: oldCookie })).status, 200);
    const legacy = jwt.sign({ id: user.user_id, role: "Student" }, process.env.JWT_SECRET, { expiresIn: "1h" });

    await EmailOtp.create({
      email: user.email,
      otp_hash: await bcrypt.hash("246810", 4),
      signup_payload: { purpose: "password_reset" },
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
      attempts: 0,
      resend_count: 1,
      last_sent_at: new Date(),
      created_at: new Date(),
    });
    await verifyAndResetPassword(user.email, (await verifyResetCode(user.email, "246810")).resetToken, "NewSecret456");

    assert.equal((await me({ Cookie: oldCookie })).status, 401);
    assert.equal((await me({ Authorization: `Bearer ${legacy}` })).status, 401);
    const second = await login(user.email, "NewSecret456");
    assert.equal(second.status, 200);
    assert.equal((await me({ Cookie: cookieOf(second) })).status, 200);
  });

  it("locks the account for 15 minutes after 5 failed logins, with the generic error", async () => {
    const login = freshLogin();
    const user = await makeUser("lock");
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await login(user.email, "WrongPass1")).status, 401);
    }
    const locked = await login(user.email, "Secret123");
    assert.equal(locked.status, 401);
    assert.deepEqual(await locked.json(), { error: "Invalid email or password." });

    const row = await User.unscoped().findByPk(user.user_id);
    const minutes = (new Date(row.locked_until) - Date.now()) / 60000;
    assert.ok(minutes > 14 && minutes <= 15, `locked for ${minutes} minutes`);

    await User.update({ locked_until: new Date(Date.now() - 1000) }, { where: { user_id: user.user_id } });
    assert.equal((await login(user.email, "Secret123")).status, 200);
  });

  it("a password reset lifts a failed-login lock, so the new password works at once", async () => {
    const login = freshLogin();
    const user = await makeUser("resetlock");
    for (let i = 0; i < 5; i += 1) await login(user.email, "WrongPass1");
    assert.ok((await User.unscoped().findByPk(user.user_id)).locked_until, "locked");
    await EmailOtp.create({
      email: user.email,
      otp_hash: await bcrypt.hash("135790", 4),
      signup_payload: { purpose: "password_reset" },
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
    });
    await verifyAndResetPassword(user.email, (await verifyResetCode(user.email, "135790")).resetToken, "NewSecret456");
    assert.equal((await login(user.email, "NewSecret456")).status, 200);
  });

  it("a successful login resets the failure counter", async () => {
    const login = freshLogin();
    const user = await makeUser("resetcount");
    await login(user.email, "WrongPass1");
    await login(user.email, "WrongPass1");
    assert.equal((await User.unscoped().findByPk(user.user_id)).failed_login_count, 2);
    assert.equal((await login(user.email, "Secret123")).status, 200);
    const row = await User.unscoped().findByPk(user.user_id);
    assert.equal(row.failed_login_count, 0);
    assert.equal(row.locked_until, null);
  });

  it("forgot-password answers the same for unknown, known and failing emails, without waiting on delivery", async () => {
    const known = await makeUser("forgot");
    const never = new Promise(() => {});
    const unknown = await requestPasswordReset("nobody_here@wmsu.edu.ph");
    const pending = await requestPasswordReset(known.email, { sendEmail: () => never });
    await EmailOtp.destroy({ where: { email: known.email } });
    const failing = await requestPasswordReset(known.email, {
      sendEmail: async () => { throw new Error("smtp down"); },
      wait: true,
    });
    const shape = ({ email: _email, ...rest }) => rest;
    assert.deepEqual(shape(pending), shape(unknown));
    assert.deepEqual(shape(failing), shape(unknown));

    const res = await fetch(`${base}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nobody_else@wmsu.edu.ph" }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(shape(await res.json()), shape(unknown));
  });

  it("PATCH /auth/me validates fields, saves middle name and suffix, and locks college/course after COR approval", async () => {
    const user = await makeUser("profile");
    await Student.create({ user_id: user.user_id, student_number: `SP-${stamp}`, college: "CCS", course: "BSCS", year_level: 1 });
    const token = jwt.sign({ id: user.user_id, role: "Student" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const patch = (body) => fetch(`${base}/api/auth/me`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });

    for (const bad of [
      { email: "x@wmsu.edu.ph" },
      { role: "Admin" },
      { firstName: "" },
      { firstName: "A".repeat(101) },
      { middleName: "<script>" },
      { college: "C".repeat(151) },
      { yearLevel: 11 },
    ]) {
      assert.equal((await patch(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
    }

    const ok = await patch({ middleName: "Santos", suffix: "Jr.", college: "CCS", program: "BSIT", yearLevel: 2 });
    assert.equal(ok.status, 200);
    const { user: session } = await ok.json();
    assert.equal(session.student.middleName, "Santos");
    assert.equal(session.student.suffix, "Jr.");
    assert.equal(session.student.course, "BSIT");
    assert.equal(session.role, "Student");

    const reviewer = await makeUser("reviewer", "Secret123", "Librarian");
    const term = await AcademicTerm.create({
      term_name: `Sec Term ${stamp}`, start_date: "2020-01-01", end_date: "2020-05-31", cor_deadline: "2020-05-31", status: "Completed",
    });
    const cor = await StudentVerification.create({
      user_id: user.user_id, term_id: term.term_id, proof_file: "x.png", status: "Approved",
      reviewed_by: reviewer.user_id, reviewed_at: new Date(), valid_from: "2020-01-01", valid_until: "2020-05-31",
    });
    try {
      assert.equal((await patch({ program: "BSCS" })).status, 409);
      assert.equal((await patch({ college: "CAS" })).status, 409);
      // Unchanged values and other fields still save.
      assert.equal((await patch({ college: "CCS", program: "BSIT", suffix: null })).status, 200);
      assert.equal((await Student.findByPk(user.user_id)).suffix, null);
    } finally {
      await cor.destroy();
      await term.destroy();
      await Student.destroy({ where: { user_id: user.user_id } });
    }
  });

  it("suspended or deactivated students can reset their password; inactive staff cannot, with the same answer", async () => {
    const plantCode = (email) => EmailOtp.create({
      email, otp_hash: bcrypt.hashSync("135790", 4), signup_payload: { purpose: "password_reset" },
      expires_at: new Date(Date.now() + 10 * 60 * 1000), attempts: 0, resend_count: 1, last_sent_at: new Date(), created_at: new Date(),
    });
    const unknown = await requestPasswordReset("nobody_at_all@wmsu.edu.ph");
    const shape = ({ email: _email, ...rest }) => rest;

    for (const status of ["Inactive", "Suspended"]) {
      const student = await makeUser(`reset_${status.toLowerCase()}`);
      await student.update({ status });
      const sent = [];
      const answer = await requestPasswordReset(student.email, { sendEmail: async (...args) => { sent.push(args); }, wait: true });
      assert.deepEqual(shape(answer), shape(unknown));
      assert.equal(sent.length, 1, `${status} student gets a code`);
      await EmailOtp.destroy({ where: { email: student.email } });
      await plantCode(student.email);
      await verifyAndResetPassword(student.email, (await verifyResetCode(student.email, "135790")).resetToken, "NewSecret456");
      assert.equal((await freshLogin()(student.email, "NewSecret456")).status, 200);
    }

    const librarian = await makeUser("reset_staff", "Secret123", "Librarian");
    await librarian.update({ status: "Inactive" });
    const sent = [];
    const answer = await requestPasswordReset(librarian.email, { sendEmail: async (...args) => { sent.push(args); }, wait: true });
    assert.deepEqual(shape(answer), shape(unknown));
    assert.equal(sent.length, 0);
    await plantCode(librarian.email);
    const { resetToken } = await verifyResetCode(librarian.email, "135790");
    await assert.rejects(verifyAndResetPassword(librarian.email, resetToken, "NewSecret456"), { status: 400, meta: { sessionExpired: true } });
  });

  it("a failing background lookup in forgot-password never becomes an unhandled rejection", async () => {
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    const originalError = console.error;
    console.error = () => {};
    try {
      for (const thrown of [new Error("db down"), null]) {
        const UserModel = { unscoped: () => ({ findOne: async () => { throw thrown; } }) };
        const result = await requestPasswordReset("someone@wmsu.edu.ph", { UserModel });
        assert.equal(result.message, "If that email is registered, a reset code has been sent.");
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      console.error = originalError;
      process.off("unhandledRejection", onUnhandled);
    }
    assert.deepEqual(unhandled, []);
  });

  it("reset uses the signup password policy", async () => {
    assert.equal(passwordPolicyError("lettersonly"), "Password must contain at least one letter and one number.");
    await assert.rejects(
      verifyAndResetPassword("x@wmsu.edu.ph", "123456", "lettersonly"),
      { status: 400, message: passwordPolicyError("lettersonly") },
    );
  });
});
