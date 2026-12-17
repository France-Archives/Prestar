import test from "node:test";
import assert from "node:assert/strict";
import {
  issueResetCode,
  verifyAndResetPassword,
  verifyResetCode,
} from "../services/passwordResetService.js";

function fixture() {
  const state = {
    users: [
      {
        user_id: 1,
        email: "student@wmsu.edu.ph",
        first_name: "Ana",
        status: "Active",
        role: "Student",
        password_hash: "old_hash",
        token_version: 1,
        async update(values) {
          if (values.password_hash) this.password_hash = values.password_hash;
          this.token_version += 1;
        },
      },
    ],
    otps: [],
  };
  let time = new Date("2026-01-01T00:00:00.000Z");
  const now = () => new Date(time);
  const advance = (ms) => { time = new Date(time.getTime() + ms); };

  const makeOtp = (fields) => ({
    ...fields,
    async update(values) { Object.assign(this, values); },
    async increment(field) { this[field] += 1; },
    async destroy() { state.otps = state.otps.filter((r) => r !== this); },
  });

  const UserModel = {
    unscoped() {
      return {
        async findOne({ where }) {
          return state.users.find((u) => u.email === where.email) ?? null;
        },
      };
    },
  };
  const EmailOtpModel = {
    async findOne({ where }) {
      return state.otps.find((r) => r.email === where.email) ?? null;
    },
    async create(fields) {
      const rec = makeOtp(fields);
      state.otps.push(rec);
      return rec;
    },
  };
  const database = {
    literal: (expr) => expr,
    async transaction(cb) {
      return cb({ LOCK: { UPDATE: "UPDATE" } });
    },
  };
  const delivered = [];
  const deps = {
    UserModel,
    EmailOtpModel,
    database,
    now,
    sendEmail: async (email, code) => {
      delivered.push({ email, code });
      return { sent: true };
    },
  };
  return { state, deps, delivered, advance };
}

test("unknown email returns the same generic error as invalid/expired code", async () => {
  const f = fixture();
  await assert.rejects(
    () => verifyResetCode("nobody@wmsu.edu.ph", "123456", f.deps),
    (err) => err.status === 400 && err.message === "Invalid or expired reset code.",
  );
});

test("wrong code counts tries left and locks after 15 attempts", async () => {
  const f = fixture();
  await issueResetCode("student@wmsu.edu.ph", f.deps);

  for (let i = 1; i <= 14; i += 1) {
    const expectedLeft = 15 - i;
    await assert.rejects(
      () => verifyResetCode("student@wmsu.edu.ph", "000000", f.deps),
      (err) => err.status === 400
        && err.meta?.remainingAttempts === expectedLeft
        && err.message.includes(`${expectedLeft} ${expectedLeft === 1 ? "try" : "tries"} left`),
    );
  }
  await assert.rejects(
    () => verifyResetCode("student@wmsu.edu.ph", "000000", f.deps),
    (err) => err.status === 400
      && err.meta?.remainingAttempts === 0
      && /Too many failed attempts/i.test(err.message),
  );
});

test("2-step reset issues a 10-min single-use token, blocks code reuse, and blocks token reuse", async () => {
  const f = fixture();
  await issueResetCode("student@wmsu.edu.ph", f.deps);
  const code = f.delivered.at(-1).code;

  // Step 2 cannot be skipped with the raw OTP
  await assert.rejects(
    () => verifyAndResetPassword("student@wmsu.edu.ph", code, "NewStrong1!", f.deps),
    { status: 400 },
  );

  // Step 1 succeeds and returns a 10-min token
  const { resetToken, expiresInSeconds } = await verifyResetCode("student@wmsu.edu.ph", code, f.deps);
  assert.ok(resetToken && resetToken.length >= 32);
  assert.equal(expiresInSeconds, 600);

  // Reusing the same 6-digit code fails
  await assert.rejects(
    () => verifyResetCode("student@wmsu.edu.ph", code, f.deps),
    { status: 400 },
  );

  // Step 2 succeeds with the token and bumps token_version
  const res = await verifyAndResetPassword("student@wmsu.edu.ph", resetToken, "NewStrong1!", f.deps);
  assert.match(res.message, /reset successfully/i);
  assert.equal(f.state.users[0].token_version, 2);
  assert.equal(f.state.otps.length, 0);

  // Token is single-use
  await assert.rejects(
    () => verifyAndResetPassword("student@wmsu.edu.ph", resetToken, "AnotherPass1!", f.deps),
    { status: 400 },
  );
});

test("expired reset token (after 10 min) is rejected", async () => {
  const f = fixture();
  await issueResetCode("student@wmsu.edu.ph", f.deps);
  const code = f.delivered.at(-1).code;
  const { resetToken } = await verifyResetCode("student@wmsu.edu.ph", code, f.deps);

  f.advance(10 * 60 * 1000 + 1);
  await assert.rejects(
    () => verifyAndResetPassword("student@wmsu.edu.ph", resetToken, "NewStrong1!", f.deps),
    (err) => err.status === 400 && err.meta?.sessionExpired === true,
  );
});
