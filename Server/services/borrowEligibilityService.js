import { Op, QueryTypes } from "sequelize";
import {
  BorrowedBook,
  BorrowRequest,
  StudentVerification,
  Suspension,
  User,
  sequelize,
} from "../models/index.js";
import { expireOverdueVerifications, getActiveTerm } from "./academicTermService.js";
import { OVERDUE_GRACE_DAYS } from "../config/libraryRules.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";

export function emailVerificationEligibilityReason(user) {
  if (user?.role !== "Student" || user.email_verified === true) return null;
  return {
    code: "EMAIL_NOT_VERIFIED",
    message: "Student email address must be verified before borrowing.",
  };
}

/** The suspension blocking a student today (Active and its date window covers today), or null. */
export function findActiveSuspension(userId, { transaction = null } = {}) {
  const todayStr = todayInLibraryTz();
  return Suspension.findOne({
    where: {
      user_id: userId,
      status: "Active",
      start_date: { [Op.lte]: todayStr },
      [Op.or]: [
        { end_date: null },
        { end_date: { [Op.gte]: todayStr } },
      ],
    },
    order: [["start_date", "DESC"]],
    transaction,
  });
}

/** e.g. "Your account is suspended until Jan 15, 2027: Damaged two books." */
export function suspensionMessage(suspension) {
  const until = suspension.end_date
    ? new Date(`${suspension.end_date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "the library lifts it";
  const reason = String(suspension.reason_details ?? "").trim().replace(/\.$/, "");
  return `Your account is suspended until ${until}${reason ? `: ${reason}` : ""}.`;
}

// Advisory-lock namespace for per-student limit checks (any int4 constant used only here).
const STUDENT_LIMIT_LOCK = 72011;

/**
 * Serialises limit checks for one student until the transaction ends, so two
 * concurrent requests can't both count below the limit and both insert.
 */
export async function lockStudentLimits(userId, transaction) {
  await sequelize.query("SELECT pg_advisory_xact_lock(:ns, :userId)", {
    replacements: { ns: STUDENT_LIMIT_LOCK, userId: Number(userId) },
    transaction,
  });
}

/**
 * Items a student holds toward MAX_ACTIVE_BORROWS / MAX_COPIES_PER_BOOK, each counted once:
 * open requests (Pending/Approved; an Approved request covers its Reserved loan),
 * picked-up loans (Borrowed) and Waiting/Ready reservations. A Ready reservation is
 * skipped while its Approved request is open (linked by reservation_id, or a legacy
 * unlinked request for the same title).
 *
 * @returns {Promise<{ total: number, forBook: number }>}
 */
export async function countHeldItems(userId, { bookId = null, excludeRequestId = null, transaction = null } = {}) {
  const [row] = await sequelize.query(
    `WITH open_requests AS (
       SELECT request_id, book_id, reservation_id, GREATEST(1, COALESCE(quantity, 1))::int AS qty
         FROM public.borrow_requests
        WHERE user_id = :userId AND status IN ('Pending', 'Approved') AND request_id <> :excludeRequestId
     ), held AS (
       SELECT book_id, qty FROM open_requests
       UNION ALL
       SELECT bb.book_id, 1 AS qty FROM public.borrowed_books bb
         JOIN public.borrow_requests br ON br.request_id = bb.request_id
        WHERE br.user_id = :userId AND bb.status = 'Borrowed'
       UNION ALL
       SELECT r.book_id, 1 AS qty FROM public.reservations r
        WHERE r.user_id = :userId AND r.status IN ('Waiting', 'Ready')
          AND NOT (r.status = 'Ready' AND EXISTS (
            SELECT 1 FROM open_requests o
             WHERE o.book_id = r.book_id
               AND (o.reservation_id = r.reservation_id OR o.reservation_id IS NULL)))
     )
     SELECT COALESCE(SUM(qty), 0)::int AS total,
            COALESCE(SUM(qty) FILTER (WHERE book_id = :bookId), 0)::int AS for_book
       FROM held`,
    {
      replacements: { userId, bookId, excludeRequestId: excludeRequestId ?? 0 },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return { total: row.total, forBook: row.for_book };
}

/**
 * Checks borrow eligibility for a given user.
 * Single source of truth used at request creation, review/approval, and pickup.
 * Evaluates all conditions and accumulates every failing reason.
 *
 * @param {number|string} userId
 * @param {{ transaction?: import("sequelize").Transaction }} [options]
 * @returns {Promise<{ eligible: boolean, reasons: Array<{ code: string, message: string, [key: string]: any }> }>}
 */
export async function checkBorrowEligibility(userId, options = {}) {
  const transaction = options.transaction || null;
  const reasons = [];

  // 1. USER_NOT_ACTIVE: user must exist, status = 'Active', role = 'Student'
  const user = await User.unscoped().findByPk(userId, {
    attributes: ["user_id", "status", "role", "email_verified"],
    transaction,
  });

  if (!user || user.status !== "Active" || user.role !== "Student") {
    reasons.push({
      code: "USER_NOT_ACTIVE",
      message: user?.status === "Inactive"
        ? "Your account is deactivated. Contact the library."
        : "User account is not active.",
    });
  }
  const emailVerificationReason = emailVerificationEligibilityReason(user);
  if (emailVerificationReason) reasons.push(emailVerificationReason);

  // 1b. ACTIVE_SUSPENSION: check if student has an active suspension
  const activeSuspension = await findActiveSuspension(userId, { transaction });
  if (activeSuspension) {
    reasons.push({
      code: "ACTIVE_SUSPENSION",
      message: suspensionMessage(activeSuspension),
      details: activeSuspension.reason_details,
    });
  }

  // Lazily transition any overdue approved verifications to 'Expired'
  await expireOverdueVerifications(new Date(), { transaction });

  // 2. NO_ACTIVE_TERM: must have an academic_terms row with status = 'Active'
  const activeTerm = await getActiveTerm({ attributes: ["term_id", "term_name", "status"], transaction });

  if (!activeTerm) {
    reasons.push({
      code: "NO_ACTIVE_TERM",
      message: "No active academic term currently exists.",
    });
  } else {
    // 3. Student verification status for the active term
    const verification = await StudentVerification.findOne({
      where: {
        user_id: userId,
        term_id: activeTerm.term_id,
      },
      attributes: ["verification_id", "status", "valid_from", "valid_until", "remarks"],
      transaction,
    });

    if (!verification) {
      reasons.push({
        code: "VERIFICATION_REQUIRED",
        message: "Student enrollment verification is required for the active academic term.",
      });
    } else if (verification.status === "Pending") {
      reasons.push({
        code: "VERIFICATION_PENDING",
        message: "Student enrollment verification is pending review.",
      });
    } else if (verification.status === "Rejected") {
      reasons.push({
        code: "VERIFICATION_REJECTED",
        message: "Student enrollment verification was rejected.",
        remarks: verification.remarks || null,
      });
    } else if (verification.status === "Expired") {
      reasons.push({
        code: "VERIFICATION_EXPIRED",
        message: "Student enrollment verification has expired for the current date.",
        valid_from: verification.valid_from,
        valid_until: verification.valid_until,
      });
    } else if (verification.status === "Approved") {
      const todayStr = todayInLibraryTz();
      const isExpired =
        (verification.valid_from && todayStr < verification.valid_from) ||
        (verification.valid_until && todayStr > verification.valid_until);

      if (isExpired) {
        reasons.push({
          code: "VERIFICATION_EXPIRED",
          message: "Student enrollment verification has expired for the current date.",
          valid_from: verification.valid_from,
          valid_until: verification.valid_until,
        });
      }
    } else {
      reasons.push({
        code: "VERIFICATION_REQUIRED",
        message: `Student enrollment verification has unapproved status: ${verification.status}`,
      });
    }
  }

  // 4. ACTIVE_PENALTY: check view v_user_active_penalties for any unpaid/partially paid penalty
  const activePenalties = await sequelize.query(
    `SELECT penalty_id, borrow_id, penalty_type, amount, amount_paid, balance, status
     FROM public.v_user_active_penalties
     WHERE user_id = :userId`,
    {
      replacements: { userId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  if (activePenalties && activePenalties.length > 0) {
    const totalBalance = activePenalties.reduce(
      (sum, p) => sum + Number(p.balance || 0),
      0,
    );
    reasons.push({
      code: "ACTIVE_PENALTY",
      message: `Student has ${activePenalties.length} active penalty/penalties with total balance of ${totalBalance.toFixed(2)}.`,
      penalties: activePenalties,
      total_balance: Number(totalBalance.toFixed(2)),
    });
  }

  // 5. OVERDUE_GRACE_EXCEEDED: a loan more than OVERDUE_GRACE_DAYS past its due date blocks borrowing
  const graceCutoff = addDays(todayInLibraryTz(), -OVERDUE_GRACE_DAYS);
  const overdueLoans = await BorrowedBook.findAll({
    where: { status: "Borrowed", due_date: { [Op.lt]: graceCutoff } },
    include: [{ model: BorrowRequest, as: "request", where: { user_id: userId }, attributes: [], required: true }],
    attributes: ["borrow_id", "book_id", "due_date"],
    transaction,
  });
  if (overdueLoans.length > 0) {
    reasons.push({
      code: "OVERDUE_GRACE_EXCEEDED",
      message: `${overdueLoans.length === 1 ? "One loan is" : `${overdueLoans.length} loans are`} overdue beyond the ${OVERDUE_GRACE_DAYS}-day grace period. Return it first.`,
      loans: overdueLoans.map((loan) => ({ borrow_id: loan.borrow_id, book_id: loan.book_id, due_date: loan.due_date })),
    });
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

export default {
  checkBorrowEligibility,
};
