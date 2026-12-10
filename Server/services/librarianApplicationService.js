// Server/services/librarianApplicationService.js
// A signed-in student applies for librarian access; an admin approves (adds a librarian role, keeps the student role) or rejects.
import { Librarian, LibrarianApplication, Student, User, sequelize } from "../models/index.js";
import { sendLibrarianApplicationDecisionEmail } from "./gmailService.js";
import { assignRoles } from "./rbacService.js";
import { createNotification } from "./notificationService.js";
import { recordAuditEntry } from "./auditLogService.js";
import withActor from "../utils/withActor.js";

export const APPLICATION_ROLES = ["LIBRARIAN_CIRCULATION", "LIBRARIAN_FULL"];
const STATUSES = ["Pending", "Approved", "Rejected"];

export class ApplicationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const err = (status, message) => new ApplicationError(status, message);

// Tests swap the sender (null restores the real Gmail one).
let mailer = null;
export function setLibrarianApplicationMailer(custom) { mailer = custom; }
const sendDecision = (...args) => (mailer?.sendDecision ?? sendLibrarianApplicationDecisionEmail)(...args);

// ─── Student: apply and see my latest application ─────────────────────────────

const formatMine = (row) => row && {
  id: String(row.application_id),
  status: row.status,
  note: row.note,
  submittedAt: new Date(row.submitted_at).toISOString(),
  reviewReason: row.review_reason ?? null,
  approvedRoleCode: row.approved_role_code ?? null,
};

export async function getMyApplication(userId) {
  const row = await LibrarianApplication.findOne({ where: { user_id: userId }, order: [["submitted_at", "DESC"], ["application_id", "DESC"]] });
  return { data: formatMine(row) ?? null };
}

export async function applyForLibrarian(userId, noteInput) {
  if (noteInput != null && typeof noteInput !== "string") throw err(400, "note must be text.");
  const note = (noteInput ?? "").trim() || null;
  if (note && note.length > 500) throw err(400, "note must be at most 500 characters.");

  let created;
  try {
    created = await withActor(userId, async (transaction) => {
      const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user || user.role !== "Student") throw err(403, "Only student accounts can apply for librarian access.");
      if (await Librarian.findByPk(userId, { attributes: ["user_id"], transaction })) throw err(409, "You already have librarian access.");
      if (await LibrarianApplication.findOne({ where: { user_id: userId, status: "Pending" }, transaction })) {
        throw err(409, "You already have an application waiting for review.");
      }
      const application = await LibrarianApplication.create({ user_id: userId, note }, { transaction });
      const id = String(application.application_id);
      const name = `${user.first_name} ${user.last_name}`.trim();
      await recordAuditEntry({
        actorUserId: userId, action: "LIBRARIAN_APPLICATION_SUBMITTED", entityTable: "librarian_applications", entityId: id,
        summary: `${name} applied for librarian access.`, transaction,
      });
      // createNotification inside a transaction waits for the commit and never throws into it.
      const admins = await User.findAll({ where: { role: "Admin", status: "Active" }, attributes: ["user_id"], transaction });
      for (const admin of admins) {
        await createNotification({
          userId: admin.user_id, type: "LIBRARIAN_APPLICATION_SUBMITTED", title: "New librarian application",
          message: `${name} applied for librarian access.`, relatedEntityType: "LIBRARIAN_APPLICATION", relatedEntityId: id,
          audience: "Staff", transaction,
        });
      }
      return application;
    });
  } catch (error) {
    // The partial unique index catches two simultaneous applications.
    if (error?.name === "SequelizeUniqueConstraintError") throw err(409, "You already have an application waiting for review.");
    throw error;
  }
  return { data: formatMine(created) };
}

// ─── Admin: list, approve, reject ─────────────────────────────────────────────

const include = [
  { model: User, as: "reviewer", attributes: ["user_id", "first_name", "last_name"], required: false },
  {
    model: User, as: "applicant", attributes: ["user_id", "first_name", "last_name", "email"],
    include: [{ model: Student, as: "student", attributes: ["student_number"], required: false }],
  },
];

function formatApplication(row) {
  const r = row.reviewer;
  return {
    id: String(row.application_id),
    userId: String(row.user_id),
    firstName: row.applicant.first_name,
    lastName: row.applicant.last_name,
    email: row.applicant.email,
    studentNumber: row.applicant.student?.student_number ?? null,
    note: row.note,
    employeeNumber: row.employee_number,
    status: row.status,
    submittedAt: new Date(row.submitted_at).toISOString(),
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    reviewedBy: r ? { id: String(r.user_id), name: `${r.first_name} ${r.last_name}`.trim() } : null,
    reason: row.review_reason ?? null,
    roleCode: row.approved_role_code ?? null,
  };
}

async function loadApplication(id) {
  return formatApplication(await LibrarianApplication.findByPk(id, { include }));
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
    where: filter, include, distinct: true,
    order: [["submitted_at", "DESC"], ["application_id", "DESC"]], limit: size, offset: (pageNo - 1) * size,
  });
  return { data: rows.map(formatApplication), meta: { page: pageNo, pageSize: size, total: count } };
}

/** Locks the row and checks it is still Pending. */
async function lockPending(id, transaction) {
  const application = await LibrarianApplication.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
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

/** LIB-000123, or LIB-000123-2, -3... when that number is taken. */
async function nextEmployeeNumber(userId, transaction) {
  const base = `LIB-${String(userId).padStart(6, "0")}`;
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await Librarian.findOne({ where: { employee_number: candidate }, attributes: ["user_id"], transaction }))) return candidate;
  }
}

function notifyApplicant(userId, id, approved, reason, transaction) {
  return createNotification({
    userId, type: approved ? "LIBRARIAN_APPLICATION_APPROVED" : "LIBRARIAN_APPLICATION_REJECTED",
    title: approved ? "Librarian access approved" : "Librarian application not approved",
    message: approved ? "You now have librarian access. Use Switch role in your profile menu." : `Reason: ${reason}`,
    relatedEntityType: "LIBRARIAN_APPLICATION", relatedEntityId: id, audience: approved ? "All" : "Student", transaction,
  });
}

export async function approveApplication(id, roleCode, actorId) {
  id = parseId(id);
  if (!APPLICATION_ROLES.includes(roleCode)) throw err(400, `roleCode must be one of: ${APPLICATION_ROLES.join(", ")}.`);
  try {
    await withActor(actorId, async (transaction) => {
      const application = await lockPending(id, transaction);
      const user = await User.findByPk(application.user_id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user || user.status !== "Active") throw err(409, "This account is not active.");
      if (await Librarian.findByPk(user.user_id, { attributes: ["user_id"], transaction })) throw err(409, "This person already has librarian access.");
      const employeeNumber = await nextEmployeeNumber(user.user_id, transaction);
      await Librarian.create({ user_id: user.user_id, employee_number: employeeNumber }, { transaction });
      // Adds to the roles they already hold, so the student role stays.
      await assignRoles(user.user_id, { accountType: "Librarian", roleCodes: [roleCode], assignedBy: actorId, transaction });
      await application.update({
        status: "Approved", reviewed_by: actorId, reviewed_at: new Date(), approved_role_code: roleCode, employee_number: employeeNumber,
      }, { transaction });
      await recordAuditEntry({
        actorUserId: actorId, action: "LIBRARIAN_APPLICATION_APPROVED", entityTable: "librarian_applications", entityId: id,
        summary: `Approved the librarian application of ${user.email} as ${roleCode}.`,
        newValues: { role_code: roleCode, user_id: String(user.user_id), employee_number: employeeNumber }, transaction,
      });
      await notifyApplicant(user.user_id, id, true, "", transaction);
    });
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") throw err(409, "This person already has librarian access.");
    throw error;
  }
  const data = await loadApplication(id);
  const emailSent = await sendDecisionSafely(data, { approved: true });
  return { data, emailSent };
}

export async function rejectApplication(id, reasonInput, actorId) {
  id = parseId(id);
  const reason = typeof reasonInput === "string" ? reasonInput.trim() : "";
  if (!reason || reason.length > 500) throw err(400, "A reason of 1 to 500 characters is required.");
  await withActor(actorId, async (transaction) => {
    const application = await lockPending(id, transaction);
    await application.update({ status: "Rejected", reviewed_by: actorId, reviewed_at: new Date(), review_reason: reason }, { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "LIBRARIAN_APPLICATION_REJECTED", entityTable: "librarian_applications", entityId: id,
      summary: `Rejected librarian application ${id}.`, newValues: { reason }, transaction,
    });
    await notifyApplicant(application.user_id, id, false, reason, transaction);
  });
  const data = await loadApplication(id);
  const emailSent = await sendDecisionSafely(data, { approved: false, reason });
  return { data, emailSent };
}
