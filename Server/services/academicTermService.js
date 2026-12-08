// Server/services/academicTermService.js
import { Op } from "sequelize";
import { AcademicTerm, StudentVerification, User, sequelize } from "../models/index.js";
import { withActor } from "../utils/withActor.js";
import { libraryDate } from "../utils/libraryDate.js";
import { createNotification } from "./notificationService.js";

export const TERM_ENDED_COR_REASON = "Term ended before review. Please submit a COR for the current term.";

/**
 * Calculates academic term details based on calendar month rules:
 * - Aug to Dec (months 8-12): 1st Term (ends Dec 31)
 * - Jan to May (months 1-5): 2nd Term (ends May 31)
 * - June to July (months 6-7): Summer Term (ends July 31)
 *
 * @param {Date|string} [dateInput]
 * @returns {{
 *   termType: '1st Term'|'2nd Term'|'Summer',
 *   termName: string,
 *   academicYear: string,
 *   startDate: string,
 *   endDate: string,
 *   corDeadline: string
 * }}
 */
export function calculateTermWindow(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid date provided for term calculation.");
  }

  const [year, month] = libraryDate(d).split("-").map(Number); // month 1 to 12, library-local

  if (month >= 8 && month <= 12) {
    // 1st Term: Aug 1 to Dec 31
    const ay = `${year}-${year + 1}`;
    return {
      termType: "1st Term",
      termName: `1st Semester ${ay}`,
      academicYear: ay,
      startDate: `${year}-08-01`,
      endDate: `${year}-12-31`,
      corDeadline: `${year}-12-31`,
    };
  }

  if (month >= 1 && month <= 5) {
    // 2nd Term: Jan 1 to May 31
    const ay = `${year - 1}-${year}`;
    return {
      termType: "2nd Term",
      termName: `2nd Semester ${ay}`,
      academicYear: ay,
      startDate: `${year}-01-01`,
      endDate: `${year}-05-31`,
      corDeadline: `${year}-05-31`,
    };
  }

  // June to July: Summer Term
  const ay = `${year - 1}-${year}`;
  return {
    termType: "Summer",
    termName: `Summer Term ${ay}`,
    academicYear: ay,
    startDate: `${year}-06-01`,
    endDate: `${year}-07-31`,
    corDeadline: `${year}-07-31`,
  };
}

/**
 * Formats a Date (as its library-local calendar date) or a date string as YYYY-MM-DD.
 */
export function formatDateOnly(dateInput = new Date()) {
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) return dateInput;
  return libraryDate(dateInput);
}

/**
 * The single admin-managed Active term (newest first if legacy data has several), or null.
 */
export function getActiveTerm({ transaction = null, attributes } = {}) {
  return AcademicTerm.findOne({ where: { status: "Active" }, order: [["start_date", "DESC"]], attributes, transaction });
}

/**
 * Finds or creates the calendar AcademicTerm for a date. Test fixtures only:
 * app code uses getActiveTerm, because terms are managed by the admin.
 * Only one term may be Active: for a date in the current window the Active term is reused
 * (or the calendar term created Active if none is); other dates get Upcoming/Completed terms.
 */
export async function getOrCreateTermForDate(dateInput = new Date(), options = {}) {
  const transaction = options.transaction || null;
  const window = calculateTermWindow(dateInput);
  const today = formatDateOnly(new Date());
  const isCurrent = window.startDate <= today && today <= window.endDate;

  if (isCurrent) {
    const active = await getActiveTerm({ transaction });
    if (active) return active;
  }

  const term = await AcademicTerm.findOne({
    where: {
      [Op.or]: [
        { term_name: window.termName },
        {
          start_date: window.startDate,
          end_date: window.endDate,
        },
      ],
    },
    transaction,
  });
  if (term) {
    if (isCurrent && term.status !== "Active") await term.update({ status: "Active" }, { transaction });
    return term;
  }

  return AcademicTerm.create(
    {
      term_name: window.termName,
      start_date: window.startDate,
      end_date: window.endDate,
      cor_deadline: window.corDeadline,
      status: isCurrent ? "Active" : window.endDate < today ? "Completed" : "Upcoming",
    },
    { transaction },
  );
}

/**
 * Checks if a string is a valid ISO date in YYYY-MM-DD format.
 */
function isValidDateStr(str) {
  if (!str || typeof str !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(`${str}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime());
}

/**
 * Normalizes status string to match PostgreSQL check constraint ('Upcoming' | 'Active' | 'Completed').
 */
function normalizeTermStatus(status) {
  if (!status) return "Upcoming";
  const s = String(status).trim().toUpperCase();
  if (s === "ACTIVE") return "Active";
  if (s === "COMPLETED") return "Completed";
  if (s === "UPCOMING") return "Upcoming";
  const firstCap = s.charAt(0) + s.slice(1).toLowerCase();
  if (["Active", "Upcoming", "Completed"].includes(firstCap)) return firstCap;
  return null;
}

/**
 * Formats an AcademicTerm database instance to match frontend expectations.
 */
export function formatAcademicTerm(term) {
  const plain = typeof term.get === "function" ? term.get({ plain: true }) : term;
  const statusStr = String(plain.status || "Upcoming").trim();
  const statusUpper = statusStr.toUpperCase();

  return {
    id: String(plain.term_id),
    termId: Number(plain.term_id),
    name: plain.term_name,
    termName: plain.term_name,
    startDate: plain.start_date,
    endDate: plain.end_date,
    corDeadline: plain.cor_deadline,
    status: statusUpper,
    statusLabel: statusStr,
    createdAt: plain.created_at ? new Date(plain.created_at).toISOString() : undefined,
    updatedAt: plain.updated_at ? new Date(plain.updated_at).toISOString() : undefined,
  };
}

/**
 * Returns all academic terms, sorted by start_date ascending (or descending).
 */
export async function listAcademicTerms() {
  const terms = await AcademicTerm.findAll({
    order: [["start_date", "ASC"], ["term_id", "ASC"]],
  });

  return terms.map(formatAcademicTerm);
}

/**
 * Gets a single academic term by ID.
 */
export async function getAcademicTermById(termId) {
  const id = Number(termId);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error("Term ID must be a positive integer.");
    err.status = 400;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  const term = await AcademicTerm.findByPk(id);
  if (!term) {
    const err = new Error("We could not find that academic term.");
    err.status = 404;
    err.code = "NOT_FOUND";
    throw err;
  }

  return formatAcademicTerm(term);
}

/**
 * Computes an academic term's status from its inclusive start/end dates
 * using the library's local calendar date (Asia/Manila), never UTC.
 * - today < start_date: Upcoming
 * - start_date <= today <= end_date: Active
 * - today > end_date: Completed
 */
export function computeTermStatus(startDate, endDate, asOfDate = new Date()) {
  const todayStr = formatDateOnly(asOfDate);
  if (todayStr < startDate) return "Upcoming";
  if (todayStr > endDate) return "Completed";
  return "Active";
}

/**
 * Finds any existing AcademicTerm whose [start_date, end_date] overlaps [startDate, endDate].
 */
async function findOverlappingTerm(startDate, endDate, excludeTermId = null, transaction = null) {
  return AcademicTerm.findOne({
    where: {
      ...(excludeTermId != null ? { term_id: { [Op.ne]: excludeTermId } } : {}),
      start_date: { [Op.lte]: endDate },
      end_date: { [Op.gte]: startDate },
    },
    order: [["start_date", "ASC"]],
    transaction,
  });
}

/**
 * Syncs every AcademicTerm's status from its dates using Asia/Manila calendar date.
 * Demotes/completes terms leaving Active before promoting a new Active term so the
 * single-active-term unique index is never violated. When any term becomes Completed,
 * closes its Pending CORs via closePendingVerificationsForInactiveTerms and notifies students.
 */
export async function syncAcademicTermStatuses(
  asOfDate = new Date(),
  { transaction = null, notify = true } = {},
) {
  const todayStr = formatDateOnly(asOfDate);

  const run = async (tx) => {
    const [completedRows] = await sequelize.query(
      `UPDATE public.academic_terms
          SET status = 'Completed'
        WHERE end_date < :todayStr
          AND status <> 'Completed'
        RETURNING term_id`,
      { replacements: { todayStr }, transaction: tx },
    );

    const [upcomingRows] = await sequelize.query(
      `UPDATE public.academic_terms
          SET status = 'Upcoming'
        WHERE start_date > :todayStr
          AND status <> 'Upcoming'
        RETURNING term_id`,
      { replacements: { todayStr }, transaction: tx },
    );

    const [activatedRows] = await sequelize.query(
      `UPDATE public.academic_terms
          SET status = 'Active'
        WHERE start_date <= :todayStr
          AND end_date >= :todayStr
          AND status <> 'Active'
        RETURNING term_id`,
      { replacements: { todayStr }, transaction: tx },
    );

    const completedIds = (completedRows || []).map((r) => r.term_id);
    const upcomingIds = (upcomingRows || []).map((r) => r.term_id);
    const activatedIds = (activatedRows || []).map((r) => r.term_id);

    let closedVerifications = [];
    if (completedIds.length > 0) {
      closedVerifications = await closePendingVerificationsForInactiveTerms({
        transaction: tx,
        asOfDate,
        notify: false,
      });
    }

    return {
      today: todayStr,
      completedIds,
      upcomingIds,
      activatedIds,
      closedVerifications,
    };
  };

  const result = transaction
    ? await run(transaction)
    : await sequelize.transaction(run);

  if (notify && !transaction && result.closedVerifications.length > 0) {
    await notifyClosedPendingVerifications(result.closedVerifications);
  }

  return result;
}

/**
 * Creates a new AcademicTerm (Admin only).
 * Status is computed automatically from the dates; manual status input is rejected.
 * Audited via withActor(actorUserId).
 */
export async function createAcademicTerm(payload, actorUserId) {
  if (payload.status !== undefined) {
    const err = new Error("Academic term status updates automatically from its dates and cannot be set manually.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  const name = String(payload.name || payload.term_name || payload.termName || "").trim();
  const startDate = payload.startDate || payload.start_date;
  const endDate = payload.endDate || payload.end_date;
  const corDeadline = payload.corDeadline || payload.cor_deadline || endDate;

  if (!name || name.length > 100) {
    const err = new Error("Term name is required and must not exceed 100 characters.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (!isValidDateStr(startDate)) {
    const err = new Error("A valid start date (YYYY-MM-DD) is required.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (!isValidDateStr(endDate)) {
    const err = new Error("A valid end date (YYYY-MM-DD) is required.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (endDate < startDate) {
    const err = new Error("End date must be on or after start date.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (!isValidDateStr(corDeadline)) {
    const err = new Error("A valid COR deadline (YYYY-MM-DD) is required.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (corDeadline < startDate) {
    const err = new Error("COR deadline cannot be before the start date.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (corDeadline > endDate) {
    const err = new Error("The COR deadline cannot be after the end date.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  // Check unique term name
  const existingName = await AcademicTerm.findOne({
    where: { term_name: name },
  });
  if (existingName) {
    const err = new Error(`An academic term with the name "${name}" already exists.`);
    err.status = 409;
    err.code = "CONFLICT";
    throw err;
  }

  // Reject overlapping date ranges so only one term can be Active
  const overlapping = await findOverlappingTerm(startDate, endDate);
  if (overlapping) {
    const err = new Error(
      `Dates overlap with "${overlapping.term_name}" (${overlapping.start_date} to ${overlapping.end_date}).`,
    );
    err.status = 409;
    err.code = "CONFLICT";
    throw err;
  }

  const now = new Date();
  const computedStatus = computeTermStatus(startDate, endDate, now);
  const closedPending = [];

  const createdTerm = await withActor(actorUserId, async (transaction) => {
    const preSync = await syncAcademicTermStatuses(now, { transaction, notify: false });
    closedPending.push(...preSync.closedVerifications);

    const created = await AcademicTerm.create(
      {
        term_name: name,
        start_date: startDate,
        end_date: endDate,
        cor_deadline: corDeadline,
        status: computedStatus,
      },
      { transaction },
    );

    const postSync = await syncAcademicTermStatuses(now, { transaction, notify: false });
    closedPending.push(...postSync.closedVerifications);
    await created.reload({ transaction });

    return formatAcademicTerm(created);
  });

  if (closedPending.length > 0) {
    await notifyClosedPendingVerifications(closedPending);
  }

  return createdTerm;
}

/**
 * Updates an existing AcademicTerm (Admin only).
 * Status is synced automatically from the dates; manual status changes are rejected.
 * Audited via withActor(actorUserId).
 */
export async function updateAcademicTerm(termId, payload, actorUserId) {
  const id = Number(termId);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error("Term ID must be a positive integer.");
    err.status = 400;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (payload.status !== undefined) {
    const err = new Error("Academic term status updates automatically from its dates and cannot be changed manually.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  const term = await AcademicTerm.findByPk(id);
  if (!term) {
    const err = new Error("We could not find that academic term.");
    err.status = 404;
    err.code = "NOT_FOUND";
    throw err;
  }

  const name = payload.name !== undefined || payload.term_name !== undefined || payload.termName !== undefined
    ? String(payload.name ?? payload.term_name ?? payload.termName ?? "").trim()
    : term.term_name;

  if (name.length === 0 || name.length > 100) {
    const err = new Error("Term name is required and must not exceed 100 characters.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  // If name changed, check uniqueness
  if (name !== term.term_name) {
    const existingName = await AcademicTerm.findOne({
      where: {
        term_name: name,
        term_id: { [Op.ne]: id },
      },
    });
    if (existingName) {
      const err = new Error(`An academic term with the name "${name}" already exists.`);
      err.status = 409;
      err.code = "CONFLICT";
      throw err;
    }
  }

  const startDate = payload.startDate || payload.start_date || term.start_date;
  const endDate = payload.endDate || payload.end_date || term.end_date;
  const corDeadline = payload.corDeadline || payload.cor_deadline || term.cor_deadline;

  if (!isValidDateStr(startDate)) {
    const err = new Error("A valid start date (YYYY-MM-DD) is required.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }
  if (!isValidDateStr(endDate)) {
    const err = new Error("A valid end date (YYYY-MM-DD) is required.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }
  if (endDate < startDate) {
    const err = new Error("End date must be on or after start date.");
    err.status = 422;
    err.code = "VALIDATION_ERROR";
    throw err;
  }

  if (corDeadline) {
    if (!isValidDateStr(corDeadline)) {
      const err = new Error("A valid COR deadline (YYYY-MM-DD) is required.");
      err.status = 422;
      err.code = "VALIDATION_ERROR";
      throw err;
    }
    if (corDeadline < startDate) {
      const err = new Error("COR deadline cannot be before the start date.");
      err.status = 422;
      err.code = "VALIDATION_ERROR";
      throw err;
    }
    if (corDeadline > endDate) {
      const err = new Error("The COR deadline cannot be after the end date.");
      err.status = 422;
      err.code = "VALIDATION_ERROR";
      throw err;
    }
  }

  // Reject overlapping date ranges so only one term can be Active
  const overlapping = await findOverlappingTerm(startDate, endDate, id);
  if (overlapping) {
    const err = new Error(
      `Dates overlap with "${overlapping.term_name}" (${overlapping.start_date} to ${overlapping.end_date}).`,
    );
    err.status = 409;
    err.code = "CONFLICT";
    throw err;
  }

  const now = new Date();
  const closedPending = [];

  const updated = await withActor(actorUserId, async (transaction) => {
    const preSync = await syncAcademicTermStatuses(now, { transaction, notify: false });
    closedPending.push(...preSync.closedVerifications);

    await term.update(
      {
        term_name: name,
        start_date: startDate,
        end_date: endDate,
        cor_deadline: corDeadline,
      },
      { transaction },
    );

    const postSync = await syncAcademicTermStatuses(now, { transaction, notify: false });
    closedPending.push(...postSync.closedVerifications);
    await term.reload({ transaction });

    return formatAcademicTerm(term);
  });

  if (closedPending.length > 0) {
    await notifyClosedPendingVerifications(closedPending);
  }

  return updated;
}

async function notifyClosedPendingVerifications(rows) {
  await Promise.all(
    rows.map((row) =>
      createNotification({
        userId: row.user_id,
        type: "COR_REJECTED",
        title: "COR closed — term ended",
        message: TERM_ENDED_COR_REASON,
        relatedEntityType: "STUDENT_VERIFICATION",
        relatedEntityId: row.verification_id,
      }).catch((err) => {
        console.warn("[Notification] Error notifying student of ended-term COR closure:", err?.message ?? err);
      }),
    ),
  );
}

/**
 * Atomically closes any Pending CORs whose academic term is Completed or past its end_date
 * (without modifying term status), setting status to Rejected with TERM_ENDED_COR_REASON
 * and notifying ONLY for rows actually changed by this UPDATE.
 */
export async function closePendingVerificationsForInactiveTerms({
  termId = null,
  transaction = null,
  asOfDate = new Date(),
  notify = true,
} = {}) {
  const closedAt = asOfDate instanceof Date ? asOfDate : new Date(asOfDate);
  const todayStr = formatDateOnly(closedAt);
  const termFilter = termId != null ? "AND sv.term_id = :termId" : "";

  const [changedRows] = await sequelize.query(
    `UPDATE public.student_verifications sv
        SET status = 'Rejected',
            remarks = :reason,
            reviewed_at = :closedAt
       FROM public.academic_terms t
      WHERE sv.term_id = t.term_id
        AND sv.status = 'Pending'
        AND (t.status = 'Completed' OR t.end_date < :todayStr)
        ${termFilter}
      RETURNING sv.verification_id, sv.user_id, sv.term_id`,
    {
      replacements: {
        reason: TERM_ENDED_COR_REASON,
        closedAt,
        todayStr,
        ...(termId != null ? { termId } : {}),
      },
      transaction,
    },
  );

  if (!changedRows || changedRows.length === 0) return [];

  if (notify) {
    await notifyClosedPendingVerifications(changedRows);
  }

  return changedRows;
}

/**
 * Checks and updates any 'Approved' verifications whose valid_until
 * has passed, transitioning their status to 'Expired', and closes any
 * 'Pending' verifications whose term is no longer 'Active'.
 *
 * @param {Date|string} [asOfDate=new Date()]
 * @param {object} [options={}]
 * @returns {Promise<number>} Number of expired verifications updated
 */
export async function expireOverdueVerifications(asOfDate = new Date(), options = {}) {
  const transaction = options.transaction || null;
  const todayStr = formatDateOnly(asOfDate);

  const [affectedCount] = await StudentVerification.update(
    { status: "Expired" },
    {
      where: {
        status: "Approved",
        valid_until: { [Op.lt]: todayStr },
      },
      transaction,
    },
  );

  await closePendingVerificationsForInactiveTerms({
    transaction,
    asOfDate,
    notify: !transaction,
  });

  return affectedCount;
}

/**
 * Formats a student verification row into clean camelCase matching frontend CorVerification.
 */
export function formatVerification(row, term = null) {
  const plain = typeof row.get === "function" ? row.get({ plain: true }) : row;
  const t = term || plain.term || null;

  return {
    id: plain.verification_id,
    userId: plain.user_id,
    academicTermId: plain.term_id,
    termId: plain.term_id,
    termName: t?.term_name || null,
    termStatus: t?.status || null,
    status: plain.status,
    submittedAt: plain.submitted_at,
    reviewedBy: plain.reviewed_by,
    reviewedAt: plain.reviewed_at,
    validFrom: plain.valid_from,
    effectiveFrom: plain.valid_from,
    validUntil: plain.valid_until,
    remarks: plain.remarks,
    rejectionReason: plain.status === "Rejected" ? plain.remarks : null,
  };
}

/**
 * Staff approves a student verification (COR):
 * - Academic term is assigned dynamically based on the approval date.
 * - Start date (valid_from) is set to the approval date.
 * - Expiry date (valid_until) is set to the end of the month of the respective term.
 * - Status is set to 'Approved'.
 *
 * @param {{
 *   verificationId: number|string,
 *   reviewerId: number|string,
 *   approvalDate?: Date|string,
 *   remarks?: string
 * }} params
 */
export async function approveStudentVerification({
  verificationId,
  reviewerId,
  approvalDate = new Date(),
  remarks = "Approved",
}) {
  return withActor(reviewerId, async (transaction) => {
    // 1. Verify reviewer is an active Librarian or Admin
    const reviewer = await User.findByPk(reviewerId, {
      attributes: ["user_id", "role", "status"],
      transaction,
    });

    // The COR_REVIEW permission is checked on the route (RBAC); here only that the reviewer is still active.
    if (!reviewer || reviewer.status !== "Active") {
      const err = new Error("Only an active reviewer can review student verification.");
      err.status = 403;
      throw err;
    }

    // 2. Load verification record
    const verification = await StudentVerification.findByPk(verificationId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!verification) {
      const err = new Error("Student verification record not found.");
      err.status = 404;
      throw err;
    }

    if (verification.status !== "Pending") {
      const err = new Error(`Only a Pending COR can be approved; this one is ${verification.status}.`);
      err.status = 409;
      throw err;
    }

    const appDate = approvalDate instanceof Date ? approvalDate : new Date(approvalDate);
    const appDateStr = formatDateOnly(appDate);

    // 3. The COR stays on the term it was submitted for, which must still be the Active term
    const term = await AcademicTerm.findByPk(verification.term_id, { transaction });
    if (!term || term.status !== "Active") {
      const err = new Error("This COR is for a term that is no longer active. The student must submit a COR for the current term.");
      err.status = 409;
      throw err;
    }

    // 4. Update verification fields
    await verification.update(
      {
        valid_from: appDateStr,
        valid_until: term.end_date,
        status: "Approved",
        reviewed_by: reviewerId,
        reviewed_at: appDate,
        remarks: remarks || "Approved",
      },
      { transaction },
    );

    return formatVerification(verification, term);
  });
}

/**
 * Staff rejects a student verification.
 */
export async function rejectStudentVerification({
  verificationId,
  reviewerId,
  remarks,
  rejectionDate = new Date(),
}) {
  if (!remarks || !remarks.trim()) {
    const err = new Error("A reason/remarks is required to reject student verification.");
    err.status = 400;
    throw err;
  }

  return withActor(reviewerId, async (transaction) => {
    const reviewer = await User.findByPk(reviewerId, {
      attributes: ["user_id", "role", "status"],
      transaction,
    });

    // The COR_REVIEW permission is checked on the route (RBAC); here only that the reviewer is still active.
    if (!reviewer || reviewer.status !== "Active") {
      const err = new Error("Only an active reviewer can review student verification.");
      err.status = 403;
      throw err;
    }

    const verification = await StudentVerification.findByPk(verificationId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!verification) {
      const err = new Error("Student verification record not found.");
      err.status = 404;
      throw err;
    }

    if (verification.status !== "Pending") {
      const err = new Error(`Only a Pending COR can be rejected; this one is ${verification.status}.`);
      err.status = 409;
      throw err;
    }

    const rejDate = rejectionDate instanceof Date ? rejectionDate : new Date(rejectionDate);

    await verification.update(
      {
        status: "Rejected",
        reviewed_by: reviewerId,
        reviewed_at: rejDate,
        remarks: remarks.trim(),
      },
      { transaction },
    );

    return formatVerification(verification);
  });
}
