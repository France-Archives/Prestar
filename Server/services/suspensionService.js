// Server/services/suspensionService.js
// Admin suspensions of students. borrowEligibilityService blocks borrowing, reserving and renewing
// while an Active suspension's date window covers today; this service creates, lists and lifts them.
import { Op } from "sequelize";
import { Student, Suspension } from "../models/index.js";
import withActor from "../utils/withActor.js";
import { todayInLibraryTz } from "../utils/libraryDate.js";
import { recordAuditEntry } from "./auditLogService.js";
import { createNotification } from "./notificationService.js";

// Same calendar day the eligibility check compares against.
const today = todayInLibraryTz;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function formatSuspension(row) {
  return {
    id: String(row.suspension_id),
    userId: String(row.user_id),
    reason: row.reason_details,
    startDate: row.start_date,
    endDate: row.end_date,
    status: String(row.status).toUpperCase(),
    suspendedBy: String(row.suspended_by),
    liftedBy: row.lifted_by ? String(row.lifted_by) : null,
    liftedAt: row.lifted_at ? new Date(row.lifted_at).toISOString() : null,
    liftRemarks: row.lift_remarks,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** Marks Active suspensions whose end date has passed as Expired, and tells each student. */
export async function liftEndedSuspensions() {
  const ended = await Suspension.findAll({ where: { status: "Active", end_date: { [Op.lt]: today() } } });
  for (const row of ended) {
    await withActor(null, async (transaction) => {
      const [count] = await Suspension.update(
        { status: "Expired", lifted_at: new Date(), lift_remarks: "Ended automatically on its end date." },
        { where: { suspension_id: row.suspension_id, status: "Active" }, transaction },
      );
      if (!count) return; // lifted concurrently
      await recordAuditEntry({
        actorUserId: null, action: "SUSPENSION_EXPIRED", entityTable: "suspensions", entityId: row.suspension_id,
        summary: `Suspension of user ${row.user_id} ended on ${row.end_date}.`,
        oldValues: { status: "Active" }, newValues: { status: "Expired" }, transaction,
      });
      await createNotification({
        userId: row.user_id, type: "ACCOUNT_REACTIVATED", title: "Suspension ended",
        message: "Your library suspension has ended. You can borrow, reserve and renew again if no other restriction applies.",
        relatedEntityType: "USER", relatedEntityId: row.user_id, transaction,
      });
    });
  }
  return ended.length;
}

export async function createSuspension({ userId, actorId, reason, endDate }) {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (!cleanReason || cleanReason.length > 2000) throw httpError(422, "A reason (up to 2000 characters) is required.");
  const start = today();
  const end = endDate === undefined || endDate === null || endDate === "" ? null : endDate;
  if (end !== null) {
    const valid = typeof end === "string" && /^\d{4}-\d{2}-\d{2}$/.test(end)
      && new Date(`${end}T00:00:00Z`).toISOString().slice(0, 10) === end;
    if (!valid) throw httpError(422, "The end date must be a valid date (YYYY-MM-DD).");
    if (end < start) throw httpError(422, "The end date cannot be in the past.");
  }

  await liftEndedSuspensions();
  return withActor(actorId, async (transaction) => {
    // suspensions.user_id references students(user_id)
    const student = await Student.findByPk(userId, { attributes: ["user_id"], transaction, lock: transaction.LOCK.UPDATE });
    if (!student) throw httpError(404, "We could not find that student.");
    const current = await Suspension.findOne({ where: { user_id: userId, status: "Active" }, transaction });
    if (current) throw httpError(409, "This student is already suspended. Lift the current suspension first.");

    const row = await Suspension.create({
      user_id: userId, reason_type: "Manual", reason_details: cleanReason, suspended_by: actorId,
      start_date: start, end_date: end, status: "Active",
    }, { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "SUSPENSION_CREATED", entityTable: "suspensions", entityId: row.suspension_id,
      summary: `Suspended user ${userId}${end ? ` until ${end}` : " until lifted"}: ${cleanReason}`,
      newValues: { user_id: String(userId), reason: cleanReason, start_date: start, end_date: end }, transaction,
    });
    await createNotification({
      userId, type: "ACCOUNT_SUSPENDED", title: "Library suspension",
      message: `You are suspended from borrowing, reserving and renewing${end ? ` until ${end}` : " until the library lifts it"}: ${cleanReason}`,
      relatedEntityType: "USER", relatedEntityId: userId, transaction,
    });
    return formatSuspension(row);
  });
}

/** One student's suspensions (newest first), or every Active one when userId is omitted. */
export async function listSuspensions({ userId } = {}) {
  await liftEndedSuspensions();
  const rows = await Suspension.findAll({
    where: userId ? { user_id: userId } : { status: "Active" },
    order: [["created_at", "DESC"], ["suspension_id", "DESC"]],
  });
  return rows.map(formatSuspension);
}

export async function liftSuspension({ suspensionId, actorId, remarks }) {
  const cleanRemarks = typeof remarks === "string" && remarks.trim() ? remarks.trim().slice(0, 2000) : null;
  return withActor(actorId, async (transaction) => {
    const row = await Suspension.findByPk(suspensionId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw httpError(404, "We could not find that suspension.");
    if (row.status !== "Active") throw httpError(409, "This suspension was already lifted.");

    await row.update({ status: "Lifted", lifted_by: actorId, lifted_at: new Date(), lift_remarks: cleanRemarks }, { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "SUSPENSION_LIFTED", entityTable: "suspensions", entityId: row.suspension_id,
      summary: `Lifted the suspension of user ${row.user_id}${cleanRemarks ? `: ${cleanRemarks}` : "."}`,
      oldValues: { status: "Active" }, newValues: { status: "Lifted", remarks: cleanRemarks }, transaction,
    });
    await createNotification({
      userId: row.user_id, type: "ACCOUNT_REACTIVATED", title: "Suspension lifted",
      message: "The library lifted your suspension. You can borrow, reserve and renew again if no other restriction applies.",
      relatedEntityType: "USER", relatedEntityId: row.user_id, transaction,
    });
    return formatSuspension(row);
  });
}
