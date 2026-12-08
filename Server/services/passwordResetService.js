// Server/services/passwordResetService.js
import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { EmailOtp, User, sequelize } from "../models/index.js";
import { sendPasswordResetEmail } from "./gmailService.js";
import { passwordPolicyError } from "../validators/authValidator.js";
import { canSignIn } from "../utils/accountStatus.js";

const PASSWORD_COST   = 12;
const OTP_HASH_COST   = 10;
const OTP_EXPIRY_MS   = 10 * 60 * 1000;  // 10 minutes
const COOLDOWN_MS     = 2  * 60 * 1000;  // 2 minutes
const MAX_OTP_COUNT   = 3;
const OTP_WINDOW_MS   = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS    = 5;
const RESET_PURPOSE   = "password_reset";

// ─── Error ────────────────────────────────────────────────────────────────────

export class PasswordResetError extends Error {
  constructor(status, message) {
    super(message);
    this.name  = "PasswordResetError";
    this.status = status;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isResetOtp(record) {
  return record?.signup_payload?.purpose === RESET_PURPOSE;
}

function snapshotOtp(record) {
  return {
    otp_hash:       record.otp_hash,
    signup_payload: record.signup_payload,
    expires_at:     record.expires_at,
    attempts:       record.attempts,
    resend_count:   record.resend_count,
    last_sent_at:   record.last_sent_at,
    created_at:     record.created_at,
  };
}

async function restoreAfterFailure(email, newHash, previous) {
  if (previous) {
    await EmailOtp.update(previous, { where: { email, otp_hash: newHash } });
  } else {
    await EmailOtp.destroy({ where: { email, otp_hash: newHash } });
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Step 1 — Request a password-reset OTP.
 *
 * Always resolves with the same generic body, whether or not the email exists, is inactive,
 * is in cooldown or the email fails to send, so the response cannot be used to enumerate
 * accounts. The lookup and delivery run after the response is decided (not awaited), which
 * keeps the response time independent of the account too. Pass overrides.wait to await it (tests).
 */
export async function requestPasswordReset(emailInput, overrides = {}) {
  const email = String(emailInput ?? "").trim().toLowerCase();
  const work = issueResetCode(email, overrides).catch((error) => {
    console.error("[Password reset] Code not issued:", error?.message ?? error);
  });
  if (overrides.wait) await work;
  return {
    message: "If that email is registered, a reset code has been sent.",
    email,
    cooldown_seconds: COOLDOWN_MS / 1000,
  };
}

/** Creates (or rotates) the reset code and emails it. Throws PasswordResetError on cooldown, cap or delivery failure. */
export async function issueResetCode(email, overrides = {}) {
  const sendEmail  = overrides.sendEmail ?? sendPasswordResetEmail;
  const UserModel  = overrides.UserModel ?? User;
  const EmailOtpModel = overrides.EmailOtpModel ?? EmailOtp;
  const now = overrides.now ?? (() => new Date());
  const currentTime = now();

  // Silently succeed when user does not exist (no enumeration)
  const user = await UserModel.unscoped().findOne({
    where: { email },
    attributes: ["user_id", "email", "first_name", "status", "role"],
  });
  // Anyone who may sign in may reset (suspended/deactivated students included); staff must be Active.
  if (!canSignIn(user)) return;

  // Check for an existing reset OTP (or a signup OTP — leave it alone)
  const existingOtp = await EmailOtpModel.findOne({ where: { email } });

  if (existingOtp && !isResetOtp(existingOtp)) {
    // There's a pending signup OTP; don't overwrite it
    return;
  }

  if (existingOtp) {
    // Cooldown check
    const elapsed = currentTime.getTime() - new Date(existingOtp.last_sent_at).getTime();
    if (elapsed < COOLDOWN_MS) {
      const remainingSeconds = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
      throw new PasswordResetError(
        429,
        `Please wait ${remainingSeconds} seconds before requesting another code.`,
      );
    }

    // 24-hour window / max-3 limit
    const windowExpired = currentTime.getTime() - new Date(existingOtp.created_at).getTime() >= OTP_WINDOW_MS;
    if (!windowExpired && existingOtp.resend_count >= MAX_OTP_COUNT) {
      throw new PasswordResetError(429, "Maximum of 3 reset codes per 24 hours reached. Please try again later.");
    }
    const nextCount = windowExpired ? 1 : existingOtp.resend_count + 1;

    const rawOtp   = String(crypto.randomInt(100000, 1000000));
    const otpHashed = await bcrypt.hash(rawOtp, OTP_HASH_COST);
    const previous  = snapshotOtp(existingOtp);

    await existingOtp.update({
      otp_hash:     otpHashed,
      expires_at:   new Date(currentTime.getTime() + OTP_EXPIRY_MS),
      attempts:     0,
      resend_count: nextCount,
      last_sent_at: currentTime,
      ...(windowExpired ? { created_at: currentTime } : {}),
    });

    try {
      const result = await sendEmail(email, rawOtp, user.first_name);
      if (result?.sent !== true) throw new Error("Delivery not confirmed.");
    } catch {
      await restoreAfterFailure(email, otpHashed, previous);
      throw new PasswordResetError(503, "Reset email could not be sent. Please try again.");
    }

    return;
  }

  // No existing OTP — create new
  const rawOtp   = String(crypto.randomInt(100000, 1000000));
  const otpHashed = await bcrypt.hash(rawOtp, OTP_HASH_COST);

  await EmailOtpModel.create({
    email,
    otp_hash:       otpHashed,
    signup_payload: { purpose: RESET_PURPOSE },
    expires_at:     new Date(currentTime.getTime() + OTP_EXPIRY_MS),
    attempts:       0,
    resend_count:   1,
    last_sent_at:   currentTime,
    created_at:     currentTime,
  });

  try {
    const result = await sendEmail(email, rawOtp, user.first_name);
    if (result?.sent !== true) throw new Error("Delivery not confirmed.");
  } catch {
    await restoreAfterFailure(email, otpHashed, null);
    throw new PasswordResetError(503, "Reset email could not be sent. Please try again.");
  }

  return;
}

/**
 * Step 2 — Verify OTP and set the new password atomically.
 */
export async function verifyAndResetPassword(emailInput, otpInput, newPassword, overrides = {}) {
  const UserModel     = overrides.UserModel     ?? User;
  const EmailOtpModel = overrides.EmailOtpModel ?? EmailOtp;
  const database      = overrides.database      ?? sequelize;
  const now           = overrides.now           ?? (() => new Date());

  const email   = String(emailInput ?? "").trim().toLowerCase();
  const otpCode = String(otpInput   ?? "").trim();

  if (!email || !otpCode || !newPassword) {
    throw new PasswordResetError(400, "Email, OTP, and new password are required.");
  }
  const passwordError = passwordPolicyError(newPassword);
  if (passwordError) {
    throw new PasswordResetError(400, passwordError);
  }

  try {
    const outcome = await database.transaction(async (t) => {
      const otpRecord = await EmailOtpModel.findOne({
        where: { email },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });

      if (!otpRecord || !isResetOtp(otpRecord)) {
        throw new PasswordResetError(404, "No password reset request found for this email.");
      }
      if (now() > new Date(otpRecord.expires_at)) {
        throw new PasswordResetError(400, "The reset code has expired. Please request a new one.");
      }
      if (otpRecord.attempts >= MAX_ATTEMPTS) {
        throw new PasswordResetError(400, "Too many failed attempts. Please request a new reset code.");
      }

      const codeMatches = await bcrypt.compare(otpCode, otpRecord.otp_hash);
      if (!codeMatches) {
        await otpRecord.increment("attempts", { by: 1, transaction: t });
        return { error: new PasswordResetError(400, "Invalid reset code.") };
      }

      // Find the user (with password_hash)
      const user = await UserModel.unscoped().findOne({
        where: { email },
        attributes: ["user_id", "status", "role"],
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!canSignIn(user)) {
        throw new PasswordResetError(404, "Account not found or is inactive.");
      }

      const newHash = await bcrypt.hash(newPassword, PASSWORD_COST);
      // Bumping token_version logs out every session issued before the reset.
      // The emailed code proves ownership, so it also lifts a failed-login lock.
      await user.update(
        { password_hash: newHash, token_version: database.literal("token_version + 1"), failed_login_count: 0, locked_until: null },
        { transaction: t },
      );
      await otpRecord.destroy({ transaction: t });

      return { result: { message: "Password has been reset successfully. You may now log in." } };
    });

    if (outcome.error) throw outcome.error;
    return outcome.result;
  } catch (error) {
    if (error instanceof PasswordResetError) throw error;
    throw error;
  }
}
