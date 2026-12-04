// Server/services/reservationService.js
import { Op } from "sequelize";
import {
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Notification,
  Reservation,
  User,
  sequelize,
} from "../models/index.js";
import {
  DEFAULT_LOAN_DAYS,
  MAX_ACTIVE_BORROWS,
  MAX_COPIES_PER_BOOK,
  MAX_REQUEST_DAYS,
  RESERVATION_HOLD_DAYS,
} from "../config/libraryRules.js";
import { checkBorrowEligibility } from "./borrowEligibilityService.js";
import withActor from "../utils/withActor.js";
import { createNotification } from "./notificationService.js";

function formatNoticeDate(date) {
  if (!date) return "";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return String(date);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export class ReservationError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "ReservationError";
    this.status = status;
    this.code = code;
    this.reasons = extra.reasons || [];
    this.details = extra;
  }
}

/**
 * Checkpoint 1: Student creates / joins a reservation queue for a book.
 * Allowed only when no copies are available in inventory.
 * Enforces all student flags, same-title limit, and total active borrows limit.
 */
export async function createReservation({ userId, bookId, requestedDays = DEFAULT_LOAN_DAYS }) {
  if (!Number.isInteger(requestedDays) || requestedDays < 1 || requestedDays > MAX_REQUEST_DAYS) {
    throw new ReservationError(422, "VALIDATION_ERROR", `Requested loan duration must be between 1 and ${MAX_REQUEST_DAYS} days.`);
  }
  // 1. Verify active book exists
  const book = await Book.findOne({
    where: { book_id: bookId, status: "Active" },
    attributes: ["book_id", "title", "status"],
  });
  if (!book) {
    throw new ReservationError(404, "BOOK_NOT_FOUND", "Reservation rejected: Active book not found.");
  }

  // 2. Check if a copy is available (reservation is only for out-of-stock books)
  const availableCopiesCount = await BookCopy.count({
    where: {
      book_id: bookId,
      status: "Available",
      condition_status: "Good",
    },
  });
  if (availableCopiesCount > 0) {
    throw new ReservationError(
      409,
      "COPY_AVAILABLE",
      "A copy of this book is currently available to borrow directly; reservation is not needed.",
    );
  }

  // 3. Evaluate student eligibility flags (Account, Suspension, Term, COR, Penalties)
  const eligibility = await checkBorrowEligibility(userId);
  if (!eligibility.eligible) {
    const primaryReason = eligibility.reasons[0];
    const reasonMsg = primaryReason?.message || "Student is not eligible to reserve books.";
    throw new ReservationError(
      403,
      primaryReason?.code || "RESERVATION_INELIGIBLE",
      `Reservation rejected: ${reasonMsg}`,
      { reasons: eligibility.reasons },
    );
  }

  // 4. Duplicate queue entry check (a student cannot join the queue twice for the same title)
  const alreadyInQueue = await Reservation.findOne({
    where: {
      user_id: userId,
      book_id: bookId,
      status: { [Op.in]: ["Waiting", "Ready"] },
    },
  });
  if (alreadyInQueue) {
    throw new ReservationError(
      409,
      "DUPLICATE_RESERVATION",
      "Reservation rejected: You are already in the reservation queue for this title.",
    );
  }

  // 5. Same-Title limit check: MAX_COPIES_PER_BOOK (active loans + approved requests + active reservations)
  const activeLoansForBook = await BorrowedBook.count({
    where: {
      book_id: bookId,
      status: "Borrowed", // a Reserved loan is already counted through its Approved request
    },
    include: [
      {
        model: BorrowRequest,
        as: "request",
        where: { user_id: userId },
        required: true,
      },
    ],
  });

  const activeRequestsForBook = await BorrowRequest.count({
    where: {
      user_id: userId,
      book_id: bookId,
      status: { [Op.in]: ["Pending", "Approved"] },
    },
  });

  const activeReservationsForBook = await Reservation.count({
    where: {
      user_id: userId,
      book_id: bookId,
      status: { [Op.in]: ["Waiting", "Ready"] },
    },
  });

  if (activeLoansForBook + activeRequestsForBook + activeReservationsForBook >= MAX_COPIES_PER_BOOK) {
    throw new ReservationError(
      409,
      "MAX_COPIES_PER_BOOK_EXCEEDED",
      `Reservation rejected: You already have active loans, requests, or queue entries for this title, reaching the limit of ${MAX_COPIES_PER_BOOK} per title.`,
    );
  }

  // 5. Total active library limit check: MAX_ACTIVE_BORROWS
  const totalActiveLoans = await BorrowedBook.count({
    where: {
      status: "Borrowed", // a Reserved loan is already counted through its Approved request
    },
    include: [
      {
        model: BorrowRequest,
        as: "request",
        where: { user_id: userId },
        required: true,
      },
    ],
  });

  const totalOpenRequests = await BorrowRequest.count({
    where: {
      user_id: userId,
      status: { [Op.in]: ["Pending", "Approved"] },
    },
  });

  const totalActiveReservations = await Reservation.count({
    where: {
      user_id: userId,
      status: { [Op.in]: ["Waiting", "Ready"] },
    },
  });

  if (totalActiveLoans + totalOpenRequests + totalActiveReservations >= MAX_ACTIVE_BORROWS) {
    throw new ReservationError(
      409,
      "MAX_ACTIVE_BORROWS_EXCEEDED",
      `Reservation rejected: You have reached the maximum allowed limit of ${MAX_ACTIVE_BORROWS} active book loans/requests/reservations.`,
    );
  }

  // 6. Join FIFO reservation queue
  try {
    return await withActor(userId, async (transaction) => {
      const reservation = await Reservation.create(
        {
          user_id: userId,
          book_id: bookId,
          reservation_date: new Date(),
          status: "Waiting",
          requested_days: requestedDays,
          remarks: `Requested loan duration: ${requestedDays} days`,
        },
        { transaction },
      );

      // Compute FIFO queue position
      const queuePosition = await Reservation.count({
        where: {
          book_id: bookId,
          status: "Waiting",
          [Op.or]: [
            { reservation_date: { [Op.lt]: reservation.reservation_date } },
            {
              reservation_date: reservation.reservation_date,
              reservation_id: { [Op.lte]: reservation.reservation_id },
            },
          ],
        },
        transaction,
      });

      try {
        await createNotification({
          userId,
          type: "RESERVATION_CONFIRMED",
          title: "Reservation confirmed",
          message: `You are in the reservation queue for "${book.title}". We will notify you when a copy is offered.`,
          relatedEntityType: "RESERVATION",
          relatedEntityId: reservation.reservation_id,
          transaction,
        });
      } catch (notifErr) {
        console.warn("[Notification] Error creating RESERVATION_CONFIRMED notification:", notifErr.message);
      }

      return {
        message: "You have joined the reservation queue successfully.",
        reservationId: reservation.reservation_id,
        id: reservation.reservation_id,
        bookId: reservation.book_id,
        bookTitle: book.title,
        status: reservation.status,
        queuePosition,
        reservedAt: reservation.reservation_date,
      };
    });
  } catch (err) {
    if (err?.original?.code === "23505") {
      throw new ReservationError(
        409,
        "DUPLICATE_RESERVATION",
        "You are already in the reservation queue for this title.",
      );
    }
    throw err;
  }
}

/**
 * List student's own reservations.
 */
export async function listMyReservations(userId, query = {}) {
  const where = { user_id: userId };
  if (query.status && query.status.trim()) {
    where.status = query.status.trim();
  }

  const reservations = await Reservation.findAll({
    where,
    include: [
      {
        model: Book,
        as: "book",
        attributes: ["book_id", "title", "isbn"],
      },
    ],
    order: [["reservation_date", "DESC"]],
  });

  const formatted = await Promise.all(
    reservations.map(async (r) => {
      let queuePosition = null;
      if (r.status === "Waiting") {
        queuePosition = await Reservation.count({
          where: {
            book_id: r.book_id,
            status: "Waiting",
            [Op.or]: [
              { reservation_date: { [Op.lt]: r.reservation_date } },
              {
                reservation_date: r.reservation_date,
                reservation_id: { [Op.lte]: r.reservation_id },
              },
            ],
          },
        });
      }

      return {
        id: r.reservation_id,
        reservationId: r.reservation_id,
        bookId: r.book_id,
        bookTitle: r.book?.title || "Unknown Book",
        isbn: r.book?.isbn || null,
        status: r.status,
        queuePosition,
        reservedAt: r.reservation_date,
        pickupDeadline: r.expires_at,
        closedAt: r.closed_at,
        remarks: r.remarks,
      };
    }),
  );

  return { reservations: formatted };
}

/**
 * Student cancels their own waiting or ready reservation.
 */
export async function cancelReservation({ reservationId, userId }) {
  return withActor(userId, async (transaction) => {
    const reservation = await Reservation.findOne({
      where: { reservation_id: reservationId, user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!reservation) {
      throw new ReservationError(404, "RESERVATION_NOT_FOUND", "Reservation not found.");
    }

    if (reservation.status !== "Waiting" && reservation.status !== "Ready") {
      throw new ReservationError(
        409,
        "INVALID_STATE",
        "This reservation can no longer be cancelled.",
      );
    }

    // If reservation was Ready, release the assigned copy and cancel the loan
    if (reservation.status === "Ready") {
      const loan = await BorrowedBook.findOne({
        where: {
          book_id: reservation.book_id,
          status: "Reserved",
        },
        include: [
          {
            model: BorrowRequest,
            as: "request",
            where: { user_id: userId },
            required: true,
          },
        ],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (loan) {
        await loan.update({ status: "Cancelled" }, { transaction });
        await BookCopy.update(
          { status: "Available" },
          { where: { copy_id: loan.copy_id }, transaction },
        );
        await loan.request.update({ status: "Cancelled", remarks: "Reservation cancelled by student" }, { transaction });
      }
    }

    await reservation.update(
      {
        status: "Cancelled",
        closed_at: new Date(),
        remarks: "Cancelled by student",
      },
      { transaction },
    );

    dispatchQueueAfterCommit(transaction, reservation.book_id);

    return {
      message: "Reservation cancelled successfully.",
      reservationId: reservation.reservation_id,
      status: "Cancelled",
    };
  });
}

/**
 * Closes the student's Ready reservation for a title once the request/loan it produced ends,
 * so it stops blocking new reservations, renewals and the staff release list.
 */
export async function closeReadyReservation({ requestId, userId, bookId, status, remarks, transaction }) {
  const request = requestId
    ? await BorrowRequest.findByPk(requestId, { attributes: ["reservation_id"], transaction })
    : null;
  // Linked request: close exactly its reservation. Legacy rows (no link): match by student + title.
  const where = request?.reservation_id
    ? { reservation_id: request.reservation_id, status: "Ready" }
    : { user_id: userId, book_id: bookId, status: "Ready" };
  return Reservation.update({ status, closed_at: new Date(), remarks }, { where, transaction });
}

/**
 * Serves the title's queue once `transaction` (which released a copy) has committed, so the
 * dispatcher sees the copy as Available. A failed dispatch is logged and never undoes the release.
 */
export function dispatchQueueAfterCommit(transaction, bookId) {
  transaction.afterCommit(() =>
    processNextInReservationQueue(bookId).catch((err) =>
      console.error(`[Reservation Queue] Dispatch for book ${bookId} failed:`, err.message),
    ),
  );
}

// Why a waiting student can't be offered a copy right now, or null when they can.
async function queueSkipReason(userId, bookId) {
  const eligibility = await checkBorrowEligibility(userId);
  if (!eligibility.eligible) {
    return eligibility.reasons[0]?.message || "Student is ineligible to borrow.";
  }

  const activeLoans = (where) =>
    BorrowedBook.count({
      where: { ...where, status: { [Op.in]: ["Reserved", "Borrowed"] } },
      include: [{ model: BorrowRequest, as: "request", where: { user_id: userId }, required: true }],
    });

  if ((await activeLoans({ book_id: bookId })) >= MAX_COPIES_PER_BOOK) {
    return `Maximum allowed copies for this title (${MAX_COPIES_PER_BOOK}) already reached.`;
  }
  if ((await activeLoans({})) >= MAX_ACTIVE_BORROWS) {
    return `Maximum allowed active library borrows (${MAX_ACTIVE_BORROWS}) reached.`;
  }
  return null;
}

/**
 * Checkpoint 2: Automated Queue Processor. Call it once a copy of the title is released
 * (after that change commits). Offers the first Available Good copy to the first eligible
 * Waiting student in FIFO order. Students ahead of them who are not eligible are skipped but
 * keep their place (still Waiting) and are told why.
 *
 * @param {number|string} bookId
 * @returns {Promise<{ assigned: true, studentId, copyId, reservationId, borrowId, pickupDeadline }|null>}
 */
export async function processNextInReservationQueue(bookId) {
  const waiting = await Reservation.findAll({
    where: { book_id: bookId, status: "Waiting" },
    order: [
      ["reservation_date", "ASC"],
      ["reservation_id", "ASC"],
    ],
  });
  if (waiting.length === 0) return null;

  const copy = await BookCopy.findOne({
    where: { book_id: bookId, status: "Available", condition_status: "Good" },
    order: [["copy_id", "ASC"]],
  });
  if (!copy) return null;

  const skipped = [];
  let result = null;
  for (const resRow of waiting) {
    const candidateUserId = resRow.user_id;
    const flagReason = await queueSkipReason(candidateUserId, bookId);
    if (flagReason) {
      skipped.push({ resRow, flagReason });
      console.log(`[Reservation Queue] Skipped student ${candidateUserId} for book ${bookId}: ${flagReason}`);
      continue;
    }

    const outcome = await withActor(candidateUserId, async (transaction) => {
      // Another dispatch may have served this student or taken the copy since we read them.
      const lockedRes = await Reservation.findOne({
        where: { reservation_id: resRow.reservation_id, status: "Waiting" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!lockedRes) return "candidate-gone";

      const lockedCopy = await BookCopy.findOne({
        where: { copy_id: copy.copy_id, status: "Available" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!lockedCopy) return "copy-gone";

      await lockedCopy.update({ status: "Reserved" }, { transaction });

      const pickupDeadline = new Date(Date.now() + RESERVATION_HOLD_DAYS * 24 * 60 * 60 * 1000);

      const borrowReq = await BorrowRequest.create(
        {
          user_id: candidateUserId,
          book_id: bookId,
          requested_days: lockedRes.requested_days ?? DEFAULT_LOAN_DAYS,
          status: "Approved",
          request_date: new Date(),
          reviewed_by: null,
          reviewed_at: new Date(),
          pickup_deadline: pickupDeadline,
          remarks: "Fulfilled from reservation queue",
          reservation_id: lockedRes.reservation_id,
        },
        { transaction },
      );

      const loan = await BorrowedBook.create(
        {
          request_id: borrowReq.request_id,
          book_id: bookId,
          copy_id: lockedCopy.copy_id,
          status: "Reserved",
          assigned_by: null,
          assigned_at: new Date(),
          due_date: null,
          issued_by: null,
          borrow_date: new Date(),
        },
        { transaction },
      );

      await lockedRes.update(
        {
          status: "Ready",
          expires_at: pickupDeadline,
          remarks: `Copy assigned (${lockedCopy.copy_id}). Ready for pickup before deadline.`,
        },
        { transaction },
      );

      const book = await Book.findByPk(bookId, { attributes: ["title"], transaction });
      await createNotification({
        userId: candidateUserId,
        type: "RESERVATION_OFFERED",
        title: "A copy is ready",
        message: `A copy of "${book?.title || "your reserved title"}" is held for you until ${formatNoticeDate(pickupDeadline)}.`,
        relatedEntityType: "RESERVATION",
        relatedEntityId: lockedRes.reservation_id,
        transaction,
      });

      console.log(
        `[Reservation Queue] Assigned copy ${lockedCopy.copy_id} to student ${candidateUserId} for book ${bookId}`,
      );

      return {
        assigned: true,
        studentId: candidateUserId,
        copyId: lockedCopy.copy_id,
        reservationId: lockedRes.reservation_id,
        borrowId: loan.borrow_id,
        pickupDeadline,
      };
    });

    if (outcome === "candidate-gone") continue;
    if (outcome !== "copy-gone") result = outcome;
    break;
  }

  if (skipped.length > 0) {
    const book = await Book.findByPk(bookId, { attributes: ["title"] });
    const startOfToday = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`); // UTC, like the eligibility checks
    for (const { resRow, flagReason } of skipped) {
      // At most one skip notice per reservation per day, however many copies are released.
      const alreadyTold = await Notification.count({
        where: {
          type: "RESERVATION_SKIPPED",
          related_entity_type: "RESERVATION",
          related_entity_id: resRow.reservation_id,
          created_at: { [Op.gte]: startOfToday },
        },
      });
      if (alreadyTold) continue;
      await createNotification({
        userId: resRow.user_id,
        type: "RESERVATION_SKIPPED",
        title: "Reserved copy passed on",
        message: `A copy of "${book?.title || "your reserved title"}" became available but could not be held for you: ${flagReason} You keep your place in the queue.`,
        relatedEntityType: "RESERVATION",
        relatedEntityId: resRow.reservation_id,
      }).catch((err) => console.warn("[Notification] Error creating RESERVATION_SKIPPED notification:", err.message));
    }
  }

  return result;
}

/**
 * Staff endpoint to view reservation queues across books.
 */
export async function listReservationsStaff(query = {}) {
  const where = {};
  if (query.status && query.status.trim()) {
    where.status = query.status.trim();
  }
  if (query.bookId || query.book_id) {
    where.book_id = query.bookId || query.book_id;
  }

  const reservations = await Reservation.findAll({
    where,
    include: [
      {
        model: Book,
        as: "book",
        attributes: ["book_id", "title", "isbn"],
      },
      {
        model: User,
        as: "student",
        attributes: ["user_id", "first_name", "last_name", "email"],
      },
    ],
    order: [
      ["book_id", "ASC"],
      ["reservation_date", "ASC"],
    ],
  });

  return { reservations };
}

export default {
  createReservation,
  listMyReservations,
  cancelReservation,
  processNextInReservationQueue,
  listReservationsStaff,
  ReservationError,
};
