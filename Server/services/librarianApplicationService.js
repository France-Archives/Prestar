// Server/services/librarianApplicationService.js
// Public "apply as librarian" (email code, same rules as student signup) and the admin review of those applications.
import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { Op, where, fn, col } from "sequelize";
import { EmailOtp, Librarian, LibrarianApplication, User, sequelize } from "../models/index.js";
import {
  OTP_HASH_COST, PASSWORD_COST, SignupError, deliverOtp, nextSendCount, restoreOtpAfterDeliveryFailure,
  signupOtpPolicy, snapshotOtp,
} from "./signupService.js";
import { sendLibrarianApplicationCodeEmail, sendLibrarianApplicationDecisionEmail } from "./gmailService.js";
import { passwordPolicyError } from "../validators/authValidator.js";
import { assignRoles } from "./rbacService.js";
import { createNotification } from "./notificationService.js";
import { recordAuditEntry } from "./auditLogService.js";
import withActor from "../utils/withActor.js";

const PURPOSE = "librarian_application";
const COOLDOWN_SECONDS = signupOtpPolicy.cooldownMs / 1000;
export const APPLICATION_ROLES = ["LIBRARIAN_CIRCULATION", "LIBRARIAN_FULL"];
const STATUSES = ["Pending", "Approved", "Rejected"];
const wmsuEmail = /^[^\s@]+@wmsu\.edu\.ph$/i;

// Tests swap the senders (null restores the real Gmail ones).
let mailer = null;
export function setLibrarianApplicationMailer(custom) { mailer = custom; }
const sendCode = (...args) => (mailer?.sendCode ?? sendLibrarianApplicationCodeEmail)(...args);
const sendDecision = (...args) => (mailer?.sendDecision ?? sendLibrarianApplicationDecisionEmail)(...args);

const isApplicationOtp = (record) => record?.signup_payload?.purpose === PURPOSE;
const normEmail = (value) => String(value ?? "").trim().toLowerCase();
const emailMatch = (email) => where(fn("lower", col("email")), email);
const err = (status, message) => new SignupError(status, message);

function cleanText(value, max, label) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max) throw err(400, `${label} is required and must be at most ${max} characters.`);
  return text;
}

async function assertEmailFree(email, transaction) {
  if (await User.findOne({ where: { email }, attributes: ["user_id"], transaction })) {
    throw err(409, "An account with that email already exists.");
  }
  if (await LibrarianApplication.findOne({ where: { [Op.and]: [emailMatch(email), { status: "Pending" }] }, attributes: ["application_id"], transaction })) {
    throw err(409, "An application for this email is already waiting for review.");
  }
}

const newCode = async () => {
  const code = String(crypto.randomInt(100000, 1000000));
  return { code, hash: await bcrypt.hash(code, OTP_HASH_COST) };
};

// ─── Public: apply, resend, verify ────────────────────────────────────────────

export async function applyAsLibrarian(input = {}) {
  const email = normEmail(input.email);
  if (!wmsuEmail.test(email)) throw err(400, "Email must be a valid WMSU email address ending with @wmsu.edu.ph.");
  const firstName = cleanText(input.firstName, 100, "First name");
  const lastName = cleanText(input.lastName, 100, "Last name");
  const employeeNumber = cleanText(input.employeeNumber, 50, "Employee number");
  const passwordError = passwordPolicyError(input.password);
  if (passwordError) throw err(400, passwordError);

  await assertEmailFree(email);

  const existing = await EmailOtp.findOne({ where: { email } });
  const currentTime = new Date();
  let nextCount = 1;
  let windowExpired = false;
  if (existing) {
    if (!isApplicationOtp(existing)) throw err(409, "Unable to apply with this email right now.");
    // Only the person who started this application (same password) may restart it.
    if (!(await bcrypt.compare(input.password, existing.signup_payload.password_hash))) {
      throw err(409, "An application for this email is already waiting for its code. Enter the code we emailed, or restart with the same password.");
    }
    const elapsed = currentTime.getTime() - new Date(existing.last_sent_at).getTime();
    if (elapsed < signupOtpPolicy.cooldownMs) {
      throw err(429, `Please wait ${Math.ceil((signupOtpPolicy.cooldownMs - elapsed) / 1000)} seconds before requesting another code.`);
    }
    ({ count: nextCount, windowExpired } = nextSendCount(existing, currentTime));
  }

  const { code, hash } = await newCode();
  const payload = {
    purpose: PURPOSE, email, first_name: firstName, last_name: lastName, employee_number: employeeNumber,
    password_hash: await bcrypt.hash(input.password, PASSWORD_COST),
  };
  const fields = {
    otp_hash: hash, signup_payload: payload, expires_at: new Date(currentTime.getTime() + signupOtpPolicy.expiryMs),
    attempts: 0, resend_count: nextCount, last_sent_at: currentTime,
  };
  const previous = existing ? snapshotOtp(existing) : null;
  if (existing) await existing.update({ ...fields, ...(windowExpired ? { created_at: currentTime } : {}) });
  else await EmailOtp.create({ email, ...fields, created_at: currentTime });

  try {
    await deliverOtp(sendCode, email, code, firstName);
  } catch (error) {
    await restoreOtpAfterDeliveryFailure(EmailOtp, email, hash, previous);
    throw error;
  }
  return { message: "We emailed you a code. Enter it to send your application.", email, cooldownSeconds: COOLDOWN_SECONDS };
}

export async function resendApplicationCode(emailInput) {
  const email = normEmail(emailInput);
  const generic = { message: "If an application is waiting for its code, a new code has been sent.", email, cooldownSeconds: COOLDOWN_SECONDS };
  const existing = await EmailOtp.findOne({ where: { email } });
  if (!isApplicationOtp(existing)) return generic;

  const currentTime = new Date();
  const elapsed = currentTime.getTime() - new Date(existing.last_sent_at).getTime();
  if (elapsed < signupOtpPolicy.cooldownMs) {
    throw err(429, `Please wait ${Math.ceil((signupOtpPolicy.cooldownMs - elapsed) / 1000)} seconds before requesting another code.`);
  }
  const { count, windowExpired } = nextSendCount(existing, currentTime);
  const { code, hash } = await newCode();
  const previous = snapshotOtp(existing);
  const [updated] = await EmailOtp.update({
    otp_hash: hash, expires_at: new Date(currentTime.getTime() + signupOtpPolicy.expiryMs), attempts: 0,
    resend_count: count, last_sent_at: currentTime, ...(windowExpired ? { created_at: currentTime } : {}),
  }, { where: { email, otp_hash: existing.otp_hash } });
  if (updated !== 1) throw err(409, "The verification request changed. Please try again.");

  try {
    await deliverOtp(sendCode, email, code, existing.signup_payload.first_name ?? "");
  } catch (error) {
    await restoreOtpAfterDeliveryFailure(EmailOtp, email, hash, previous);
    throw error;
  }
  return { ...generic, message: "A new code has been sent to your email." };
}

export async function verifyApplication(emailInput, codeInput) {
  const email = normEmail(emailInput);
  const code = String(codeInput ?? "").trim();
  try {
    const outcome = await sequelize.transaction(async (transaction) => {
      const otp = await EmailOtp.findOne({ where: { email }, transaction, lock: transaction.LOCK.UPDATE });
      if (!isApplicationOtp(otp)) throw err(404, "No pending application found for this email.");
      if (new Date() > new Date(otp.expires_at)) throw err(400, "The code has expired. Please request a new one.");
      if (otp.attempts >= signupOtpPolicy.maxAttempts) throw err(400, "Too many failed attempts. Please request a new code.");
      if (!(await bcrypt.compare(code, otp.otp_hash))) {
        await otp.increment("attempts", { by: 1, transaction });
        return { error: err(400, "Invalid code.") };
      }

      const p = otp.signup_payload;
      await assertEmailFree(email, transaction);
      const application = await LibrarianApplication.create({
        email, first_name: p.first_name, last_name: p.last_name, employee_number: p.employee_number,
        password_hash: p.password_hash, status: "Pending", submitted_at: new Date(),
      }, { transaction });
      await otp.destroy({ transaction });

      const id = String(application.application_id);
      const name = `${p.first_name} ${p.last_name}`.trim();
      await recordAuditEntry({
        actorUserId: null, action: "LIBRARIAN_APPLICATION_SUBMITTED", entityTable: "librarian_applications", entityId: id,
        summary: `${name} (${email}) applied to be a librarian.`, transaction,
      });
      // createNotification inside a transaction waits for the commit and never throws into it.
      const admins = await User.findAll({ where: { role: "Admin", status: "Active" }, attributes: ["user_id"], transaction });
      for (const admin of admins) {
        await createNotification({
          userId: admin.user_id, type: "LIBRARIAN_APPLICATION_SUBMITTED", title: "New librarian application",
          message: `${name} applied to be a librarian.`, relatedEntityType: "LIBRARIAN_APPLICATION", relatedEntityId: id, transaction,
        });
      }
      return { ok: true };
    });
    if (outcome.error) throw outcome.error;
    return { message: "Application sent. You will get an email once an admin reviews it." };
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") {
      throw err(409, "An application for this email is already waiting for review.");
    }
    throw error;
  }
}

// ─── Admin: list, approve, reject ─────────────────────────────────────────────

const reviewerInclude = [{ model: User, as: "reviewer", attributes: ["user_id", "first_name", "last_name"], required: false }];

function formatApplication(row) {
  const r = row.reviewer;
  return {
    id: String(row.application_id),
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    employeeNumber: row.employee_number,
    status: row.status,
    submittedAt: new Date(row.submitted_at).toISOString(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    reviewedBy: r ? { id: String(r.user_id), name: `${r.first_name} ${r.last_name}`.trim() } : null,
    reason: row.review_reason ?? null,
    roleCode: row.approved_role_code ?? null,
    userId: row.user_id ? String(row.user_id) : null,
  };
}

async function loadApplication(id) {
  return formatApplication(await LibrarianApplication.findByPk(id, { include: reviewerInclude }));
}

function parseId(value) {
  if (!/^\d{1,15}$/.test(String(value))) throw err(404, "Application not found.");
  return String(value);
}

export async function listApplications({ status = "Pending", page = 1, pageSize = 20 } = {}) {
  if (status !== "all" && !STATUSES.includes(status)) throw err(400, "status must be Pending, Approved, Rejected or all.");
  const pageNo = Number(page);
  const size = Number(pageSize);
  if (!Number.isInteger(pageNo) || pageNo < 1) throw err(400, "page must be a positive whole number.");
  if (!Number.isInteger(size) || size < 1 || size > 100) throw err(400, "pageSize must be between 1 and 100.");

  const filter = status === "all" ? {} : { status };
  const { rows, count } = await LibrarianApplication.findAndCountAll({
    where: filter, include: reviewerInclude, distinct: true,
    order: [["submitted_at", "DESC"], ["application_id", "DESC"]], limit: size, offset: (pageNo - 1) * size,
  });
  return { data: rows.map(formatApplication), meta: { page: pageNo, pageSize: size, total: count } };
}

/** Locks the row and checks it is still Pending. Hash included (unscoped) so approval can copy it. */
async function lockPending(id, transaction) {
  const application = await LibrarianApplication.unscoped().findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!application) throw err(404, "Application not found.");
  if (application.status !== "Pending") throw err(409, `This application was already ${application.status.toLowerCase()}.`);
  return application;
}

async function sendDecisionSafely(application, details) {
  try {
    const result = await sendDecision(application.email, { firstName: application.firstName, ...details });
    return result?.sent === true;
  } catch (error) {
    console.error("[Librarian application] Decision email not sent:", error?.message ?? error);
    return false;
  }
}

export async function approveApplication(id, roleCode, actorId) {
  id = parseId(id);
  if (!APPLICATION_ROLES.includes(roleCode)) throw err(400, `roleCode must be one of: ${APPLICATION_ROLES.join(", ")}.`);
  try {
    await withActor(actorId, async (transaction) => {
      const application = await lockPending(id, transaction);
      if (await User.findOne({ where: { email: application.email }, attributes: ["user_id"], transaction })) {
        throw err(409, "An account with that email already exists.");
      }
      if (await Librarian.findOne({ where: { employee_number: application.employee_number }, attributes: ["user_id"], transaction })) {
        throw err(409, "That employee number is already used by another librarian.");
      }
      const user = await User.create({
        first_name: application.first_name, last_name: application.last_name, email: application.email,
        password_hash: application.password_hash, role: "Librarian", status: "Active", email_verified: true,
      }, { transaction });
      await Librarian.create({ user_id: user.user_id, employee_number: application.employee_number }, { transaction });
      await assignRoles(user.user_id, { accountType: "Librarian", roleCodes: [roleCode], assignedBy: actorId, transaction });
      await application.update({
        status: "Approved", reviewed_by: actorId, reviewed_at: new Date(), approved_role_code: roleCode,
        user_id: user.user_id, password_hash: null,
      }, { transaction });
      await recordAuditEntry({
        actorUserId: actorId, action: "LIBRARIAN_APPLICATION_APPROVED", entityTable: "librarian_applications", entityId: id,
        summary: `Approved the librarian application of ${application.email} as ${roleCode}.`,
        newValues: { role_code: roleCode, user_id: String(user.user_id) }, transaction,
      });
    });
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") throw err(409, "An account or librarian with these details already exists.");
    throw error;
  }
  const data = await loadApplication(id);
  const emailSent = await sendDecisionSafely(data, {
    approved: true, loginUrl: `${process.env.APP_PUBLIC_URL || "http://localhost:5173"}/login`,
  });
  return { data, emailSent };
}

export async function rejectApplication(id, reasonInput, actorId) {
  id = parseId(id);
  const reason = typeof reasonInput === "string" ? reasonInput.trim() : "";
  if (!reason || reason.length > 500) throw err(400, "A reason of 1 to 500 characters is required.");
  await withActor(actorId, async (transaction) => {
    const application = await lockPending(id, transaction);
    await application.update({
      status: "Rejected", reviewed_by: actorId, reviewed_at: new Date(), review_reason: reason, password_hash: null,
    }, { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "LIBRARIAN_APPLICATION_REJECTED", entityTable: "librarian_applications", entityId: id,
      summary: `Rejected the librarian application of ${application.email}.`, newValues: { reason }, transaction,
    });
  });
  const data = await loadApplication(id);
  const emailSent = await sendDecisionSafely(data, { approved: false, reason });
  return { data, emailSent };
}
