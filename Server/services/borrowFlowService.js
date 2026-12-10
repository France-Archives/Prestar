// Server/services/borrowFlowService.js
import { toCoverUrl } from "../utils/coverUrl.js";
import { Op, QueryTypes, UniqueConstraintError } from "sequelize";
import {
  Author,
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Student,
  User,
  StudentVerification,
  Renewal,
  sequelize,
} from "../models/index.js";
import {
  MAX_ACTIVE_BORROWS,
  MAX_COPIES_PER_BOOK,
  MAX_REQUEST_DAYS,
  PICKUP_WINDOW_DAYS,
} from "../config/libraryRules.js";
import withActor from "../utils/withActor.js";
import { addDays, daysBetween, todayInLibraryTz } from "../utils/libraryDate.js";
import { checkBorrowEligibility, countHeldItems, lockStudentLimits } from "./borrowEligibilityService.js";
import { getActiveTerm } from "./academicTermService.js";
import { closeReadyReservation, dispatchQueueAfterCommit, processNextInReservationQueue } from "./reservationService.js";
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

export class BorrowFlowError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "BorrowFlowError";
    this.status = status;
    this.code = code;
    this.reasons = extra.reasons || [];
    this.details = extra;
  }
}

/**
 * Step 5: If pickup_deadline passes without pickup:
 * request -> 'Expired', borrowed_books -> 'Cancelled', copy -> 'Available'.
 * Runs lazily with no actor user (session app.user_id unset).
 */
export async function expireStalePickups() {
  const expired = await withActor(null, async (transaction) => {
    const expiredRequests = await BorrowRequest.findAll({
      where: {
        status: "Approved",
        pickup_deadline: { [Op.lt]: new Date() },
      },
      attributes: ["request_id", "user_id", "book_id"],
      transaction,
      lock: transaction.LOCK.UPDATE,
      skipLocked: true,
    });

    if (expiredRequests.length === 0) return [];

    for (const reqRow of expiredRequests) {
      const loans = await BorrowedBook.findAll({
        where: { request_id: reqRow.request_id, status: "Reserved" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      for (const loan of loans) {
        await loan.update({ status: "Cancelled" }, { transaction });
        await BookCopy.update(
          { status: "Available" },
          { where: { copy_id: loan.copy_id }, transaction },
        );
      }

      await BorrowRequest.update(
        { status: "Expired" },
        { where: { request_id: reqRow.request_id }, fields: ["status"], transaction },
      );
      await closeReadyReservation({
        requestId: reqRow.request_id, userId: reqRow.user_id, bookId: reqRow.book_id, status: "Expired", remarks: "Not picked up in time", transaction,
      });

      if (reqRow.user_id) {
        try {
          const book = await Book.findByPk(reqRow.book_id, {
            attributes: ["title"],
            transaction,
          });
          const bookTitle = book?.title || "your requested book";
          await createNotification({
            userId: reqRow.user_id,
            type: "BORROW_REQUEST_EXPIRED",
            title: "Request expired",
            message: `Your pickup reservation for "${bookTitle}" has expired because it was not picked up before the deadline.`,
            relatedEntityType: "BORROWING_REQUEST",
            relatedEntityId: reqRow.request_id,
            transaction,
          });
        } catch (notifErr) {
          console.warn("[Notification] Error creating BORROW_REQUEST_EXPIRED notification:", notifErr.message);
        }
      }
    }

    return expiredRequests;
  });

  // Released copies go to the next student in the queue, after commit so the copy reads as Available.
  for (const bookId of new Set(expired.map((row) => String(row.book_id)))) {
    await processNextInReservationQueue(bookId).catch((err) => console.error("[Queue dispatch after expiry]:", err.message));
  }
  return expired.length;
}

/**
 * Step 1: Student creates a borrow request.
 * Automatically checks for flags:
 * - Active book exists
 * - Valid requested duration
 * - Active good-condition copies available
 * - User eligibility flags (Active account, Active suspension, Active term, COR verification, Unpaid penalties)
 * - Additional flags:
 *   - Max copies per title (MAX_COPIES_PER_BOOK)
 *   - Max active borrows total (MAX_ACTIVE_BORROWS)
 *
 * If ANY flag is detected:
 * - Throws BorrowFlowError with a specific message stating why it was rejected based on the flag.
 *
 * If NO flags are detected:
 * - Automatically assigns an available copy (status: 'Reserved')
 * - Creates the borrow_requests record with status 'Approved'
 * - Creates the borrowed_books record with status 'Reserved'
 */
export async function createBorrowRequest(arg1, arg2, arg3, arg4) {
  let userId, bookId, requestedDays, quantity;
  if (typeof arg1 === "object" && arg1 !== null && !Array.isArray(arg1)) {
    userId = arg1.userId ?? arg1.user_id;
    bookId = arg1.bookId ?? arg1.book_id;
    requestedDays = arg1.requestedDays ?? arg1.requested_days ?? arg1.requestedDurationDays ?? 7;
    quantity = arg1.quantity ?? 1;
  } else {
    userId = arg1;
    bookId = arg2;
    requestedDays = arg3 ?? 7;
    quantity = arg4 ?? 1;
  }

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_COPIES_PER_BOOK) {
    throw new BorrowFlowError(
      400,
      "INVALID_QUANTITY",
      `Quantity must be between 1 and ${MAX_COPIES_PER_BOOK}.`,
    );
  }

  // 1. Flag: Active book existence
  const book = await Book.findOne({
    where: { book_id: bookId, status: "Active" },
    attributes: ["book_id", "title", "status"],
  });
  if (!book) {
    throw new BorrowFlowError(
      404,
      "BOOK_NOT_FOUND",
      "This book is no longer available.",
    );
  }

  // 2. Flag: Loan duration validity
  if (
    !Number.isInteger(requestedDays) ||
    requestedDays < 1 ||
    requestedDays > MAX_REQUEST_DAYS
  ) {
    throw new BorrowFlowError(
      400,
      "INVALID_REQUESTED_DAYS",
      `Loan duration must be between 1 and ${MAX_REQUEST_DAYS} days.`,
    );
  }

  // 3. Flag: Available good-condition copies in inventory
  const availableCount = await BookCopy.count({
    where: {
      book_id: bookId,
      status: "Available",
      condition_status: "Good",
    },
  });
  if (availableCount < quantity) {
    throw new BorrowFlowError(
      409,
      "NO_COPY_AVAILABLE",
      availableCount === 0
        ? "No copies are currently available for this book."
        : `Only ${availableCount} ${availableCount === 1 ? "copy is" : "copies are"} currently available for this book.`,
    );
  }

  // 4. Flags: Account active, Active suspension, Active term, COR enrollment verification, Unpaid penalties
  const eligibility = await checkBorrowEligibility(userId);
  if (!eligibility.eligible) {
    const primaryReason = eligibility.reasons[0];
    const reasonMsg = primaryReason?.message || "You are not eligible to borrow right now.";
    throw new BorrowFlowError(
      403,
      primaryReason?.code || "BORROW_INELIGIBLE",
      reasonMsg,
      { reasons: eligibility.reasons },
    );
  }

  // 5-6. Limits are counted under a per-student lock in the same transaction as the insert,
  // so concurrent requests can't both pass.
  try {
    return await withActor(userId, async (transaction) => {
      await lockStudentLimits(userId, transaction);
      const held = await countHeldItems(userId, { bookId, transaction });

      // 5. Max copies borrowed / requested per title
      if (held.forBook + quantity > MAX_COPIES_PER_BOOK) {
        const remaining = Math.max(0, MAX_COPIES_PER_BOOK - held.forBook);
        throw new BorrowFlowError(
          409,
          "MAX_COPIES_PER_BOOK_EXCEEDED",
          remaining > 0
            ? `You can borrow up to ${remaining} more ${remaining === 1 ? "copy" : "copies"} of this book (limit: ${MAX_COPIES_PER_BOOK} per book).`
            : `Limit reached: ${MAX_COPIES_PER_BOOK} ${MAX_COPIES_PER_BOOK === 1 ? "copy" : "copies"} per book.`,
        );
      }

      // 6. Max active borrows total
      if (held.total + quantity > MAX_ACTIVE_BORROWS) {
        throw new BorrowFlowError(
          409,
          "MAX_ACTIVE_BORROWS_EXCEEDED",
          `You have reached the maximum of ${MAX_ACTIVE_BORROWS} active loans and requests.`,
        );
      }

      // 7. All flags passed: System assigns available copies, auto-approves request, and creates borrowed_books rows
      const copies = await BookCopy.findAll({
        where: {
          book_id: bookId,
          status: "Available",
          condition_status: "Good",
        },
        order: [["copy_id", "ASC"]],
        limit: quantity,
        transaction,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true,
      });

      if (copies.length < quantity) {
        throw new BorrowFlowError(
          409,
          "NO_COPY_AVAILABLE",
          copies.length === 0
            ? "No copies are currently available for this book."
            : `Only ${copies.length} ${copies.length === 1 ? "copy is" : "copies are"} currently available for this book.`,
        );
      }

      for (const copy of copies) {
        await copy.update({ status: "Reserved" }, { transaction });
      }

      const pickupDeadline = new Date(
        Date.now() + PICKUP_WINDOW_DAYS * 24 * 60 * 60 * 1000,
      );

      // System creates Approved request row
      const created = await BorrowRequest.create(
        {
          user_id: userId,
          book_id: bookId,
          requested_days: requestedDays,
          quantity,
          status: "Approved",
          request_date: new Date(),
          reviewed_by: null,
          reviewed_at: new Date(),
          pickup_deadline: pickupDeadline,
          remarks: "Auto-approved by system",
        },
        { transaction },
      );

      // System creates Reserved rows in borrowed_books (one per copy)
      const borrowedBooks = [];
      for (const copy of copies) {
        const bb = await BorrowedBook.create(
          {
            request_id: created.request_id,
            book_id: bookId,
            copy_id: copy.copy_id,
            status: "Reserved",
            assigned_by: null,
            assigned_at: new Date(),
            due_date: null,
            issued_by: null,
            borrow_date: new Date(),
          },
          { transaction },
        );
        borrowedBooks.push(bb);
      }
      const copy = copies[0];
      const borrowedBook = borrowedBooks[0];

      try {
        const deadlineStr = formatNoticeDate(pickupDeadline);
        const qtyText = quantity > 1 ? ` (${quantity} copies)` : "";
        await createNotification({
          userId,
          type: "BORROW_REQUEST_APPROVED",
          title: "Request approved",
          message: `Your request for "${book.title}"${qtyText} was approved. Pick it up by ${deadlineStr} at the library.`,
          relatedEntityType: "BORROWING_REQUEST",
          relatedEntityId: created.request_id,
          transaction,
        });
      } catch (notifErr) {
        console.warn("[Notification] Error creating BORROW_REQUEST_APPROVED notification:", notifErr.message);
      }

      return {
        id: created.request_id,
        requestId: created.request_id,
        userId: created.user_id,
        bookId: created.book_id,
        bookTitle: book.title,
        requestedDurationDays: created.requested_days,
        quantity: created.quantity,
        status: created.status,
        requestedAt: created.request_date,
        approvedAt: created.reviewed_at,
        pickupDeadline: created.pickup_deadline,
        assignedCopyId: copy.copy_id,
        copyBarcode: copy.barcode || copy.accession_no || null,
        copies: copies.map((c) => ({ id: c.copy_id, barcode: c.barcode || c.accession_no || null })),
        loanId: borrowedBook.borrow_id,
        borrowId: borrowedBook.borrow_id,
        loan: {
          borrowId: borrowedBook.borrow_id,
          requestId: created.request_id,
          bookId: created.book_id,
          copyId: copy.copy_id,
          status: borrowedBook.status,
          assignedAt: borrowedBook.assigned_at,
        },
        decisionReason: null,
        remarks: created.remarks,
      };
    });
  } catch (error) {
    if (
      error instanceof UniqueConstraintError ||
      error?.original?.code === "23505"
    ) {
      const constraint = error?.original?.constraint ?? error?.parent?.constraint ?? "";
      if (constraint === "uq_borrowed_books_active_copy") {
        throw new BorrowFlowError(
          409,
          "COPY_TAKEN",
          "That copy was just taken, please try again.",
        );
      }
      if (constraint === "uq_borrow_requests_active_per_book") {
        throw new BorrowFlowError(
          409,
          "DUPLICATE_REQUEST",
          "You already have an active request for this book.",
        );
      }
      throw new BorrowFlowError(
        409,
        "CONFLICT",
        "That copy was just taken, please try again.",
      );
    }
    if (error?.original?.code === "P0001") {
      throw new BorrowFlowError(
        403,
        "BORROW_INELIGIBLE",
        `Borrow request rejected: ${error.message}`,
        {
          reasons: [{ code: "TRIGGER_REJECTED", message: error.message }],
        },
      );
    }
    throw error;
  }
}

/**
 * Step 1b: Student cancels their own pending or approved borrow request.
 */
export async function cancelBorrowRequest({ requestId, userId }) {
  await expireStalePickups();

  return withActor(userId, async (transaction) => {
    const request = await BorrowRequest.findOne({
      where: { request_id: requestId, user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!request) {
      throw new BorrowFlowError(404, "REQUEST_NOT_FOUND", "Borrow request not found.");
    }

    if (request.status !== "Pending" && request.status !== "Approved") {
      throw new BorrowFlowError(
        409,
        "INVALID_STATE",
        "This request can no longer be cancelled.",
      );
    }

    // Release all reserved copies if request was Approved
    const loans = await BorrowedBook.findAll({
      where: { request_id: requestId, status: "Reserved" },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    for (const loan of loans) {
      await loan.update({ status: "Cancelled" }, { transaction });
      await BookCopy.update(
        { status: "Available" },
        { where: { copy_id: loan.copy_id }, transaction },
      );
    }

    await request.update(
      {
        status: "Cancelled",
        remarks: "Cancelled by the student",
      },
      { transaction },
    );
    await closeReadyReservation({
      requestId: request.request_id, userId, bookId: request.book_id, status: "Cancelled", remarks: "Request cancelled by the student", transaction,
    });

    dispatchQueueAfterCommit(transaction, request.book_id);

    return {
      id: request.request_id,
      request_id: request.request_id,
      status: "Cancelled",
      decisionReason: "Cancelled by the student",
      remarks: "Cancelled by the student",
    };
  });
}

/**
 * Step 1c: Staff cancel a student's open request (Pending, or Approved and not picked up).
 * The reserved copy goes back to Available and the student is notified.
 */
export async function cancelBorrowRequestAsStaff({ requestId, staffId, reason }) {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (!cleanReason) {
    throw new BorrowFlowError(422, "REASON_REQUIRED", "A reason is required to cancel a request.");
  }
  if (cleanReason.length > 2000) {
    throw new BorrowFlowError(422, "VALIDATION_ERROR", "The reason must be at most 2000 characters.");
  }
  await expireStalePickups();

  const result = await withActor(staffId, async (transaction) => {
    const request = await BorrowRequest.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!request) {
      throw new BorrowFlowError(404, "REQUEST_NOT_FOUND", "Borrow request not found.");
    }
    if (request.status !== "Pending" && request.status !== "Approved") {
      throw new BorrowFlowError(409, "INVALID_STATE", "Only a pending or approved request that was not picked up can be cancelled.");
    }

    const loans = await BorrowedBook.findAll({
      where: { request_id: request.request_id, status: "Reserved" },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    for (const loan of loans) {
      await loan.update({ status: "Cancelled" }, { transaction });
      await BookCopy.update({ status: "Available" }, { where: { copy_id: loan.copy_id }, transaction });
    }

    const remarks = `Cancelled by staff: ${cleanReason}`;
    await BorrowRequest.update(
      { status: "Cancelled", remarks, reviewed_by: staffId, reviewed_at: new Date() },
      { where: { request_id: request.request_id }, fields: ["status", "remarks", "reviewed_by", "reviewed_at"], transaction },
    );
    await closeReadyReservation({
      requestId: request.request_id, userId: request.user_id, bookId: request.book_id, status: "Cancelled", remarks: "Request cancelled by staff", transaction,
    });

    const book = await Book.findByPk(request.book_id, { attributes: ["title"], transaction });
    await createNotification({
      userId: request.user_id,
      type: "BORROW_REQUEST_CANCELLED",
      title: "Borrow request cancelled",
      message: `The library cancelled your request for "${book?.title || "your requested book"}": ${cleanReason}`,
      relatedEntityType: "BORROWING_REQUEST",
      relatedEntityId: request.request_id,
      transaction,
    });

    return {
      id: request.request_id,
      request_id: request.request_id,
      bookId: request.book_id,
      status: "Cancelled",
      remarks,
      decisionReason: remarks,
      copyReleased: loans.length > 0,
    };
  });

  // After commit: offer the released copy to the next student waiting for this title.
  if (result.copyReleased) {
    await processNextInReservationQueue(result.bookId).catch((error) => console.error(error));
  }
  return result;
}

/**
 * Step 2: Librarian reviews a pending borrow request.
 */
export async function reviewBorrowRequest({
  requestId,
  reviewerId,
  decision,
  remarks,
  copyId,
}) {
  await expireStalePickups();

  return withActor(reviewerId, async (transaction) => {
    const request = await BorrowRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!request) {
      throw new BorrowFlowError(404, "REQUEST_NOT_FOUND", "Borrow request not found.");
    }
    if (request.status !== "Pending" && request.status !== "Approved") {
      throw new BorrowFlowError(
        409,
        "INVALID_STATUS",
        "Only pending or approved requests can be reviewed.",
      );
    }

    if (decision === "reject") {
      if (!remarks || !remarks.trim()) {
        throw new BorrowFlowError(
          400,
          "REMARKS_REQUIRED",
          "Remarks are required when rejecting a request.",
        );
      }

      // If already approved, cancel the reserved loan and release copy
      if (request.status === "Approved") {
        const loan = await BorrowedBook.findOne({
          where: { request_id: requestId, status: "Reserved" },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (loan) {
          await loan.update({ status: "Cancelled" }, { transaction });
          await BookCopy.update(
            { status: "Available" },
            { where: { copy_id: loan.copy_id }, transaction },
          );
        }
      }

      await BorrowRequest.update(
        {
          status: "Rejected",
          reviewed_by: reviewerId,
          reviewed_at: new Date(),
          remarks: remarks.trim(),
        },
        {
          where: { request_id: requestId },
          fields: ["status", "reviewed_by", "reviewed_at", "remarks"],
          transaction,
        },
      );
      await closeReadyReservation({
        requestId: request.request_id, userId: request.user_id, bookId: request.book_id, status: "Cancelled", remarks: "Request rejected by staff", transaction,
      });

      try {
        const book = await Book.findByPk(request.book_id, {
          attributes: ["title"],
          transaction,
        });
        const bookTitle = book?.title || "your requested book";
        await createNotification({
          userId: request.user_id,
          type: "BORROW_REQUEST_REJECTED",
          title: "Request not approved",
          message: `Your request for "${bookTitle}" was not approved. Reason: ${remarks.trim()}`,
          relatedEntityType: "BORROWING_REQUEST",
          relatedEntityId: requestId,
          transaction,
        });
      } catch (notifErr) {
        console.warn("[Notification] Error creating BORROW_REQUEST_REJECTED notification:", notifErr.message);
      }

      dispatchQueueAfterCommit(transaction, request.book_id);

      return {
        message: "Request rejected successfully.",
        request_id: requestId,
        status: "Rejected",
        remarks: remarks.trim(),
      };
    }

    // decision === 'approve'
    // Check if there is already a reserved loan for this request
    const existingLoan = await BorrowedBook.findOne({
      where: { request_id: request.request_id, status: "Reserved" },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (request.status === "Approved" && existingLoan && (!copyId || String(existingLoan.copy_id) === String(copyId))) {
      await BorrowRequest.update(
        {
          reviewed_by: reviewerId,
          reviewed_at: new Date(),
          remarks: remarks?.trim() || request.remarks,
        },
        {
          where: { request_id: requestId },
          fields: ["reviewed_by", "reviewed_at", "remarks"],
          transaction,
        },
      );

      try {
        const book = await Book.findByPk(request.book_id, {
          attributes: ["title"],
          transaction,
        });
        const bookTitle = book?.title || "your requested book";
        const deadlineStr = formatNoticeDate(request.pickup_deadline);
        await createNotification({
          userId: request.user_id,
          type: "BORROW_REQUEST_APPROVED",
          title: "Request approved",
          message: `Your request for "${bookTitle}" was approved. Pick it up by ${deadlineStr} at the library.`,
          relatedEntityType: "BORROWING_REQUEST",
          relatedEntityId: requestId,
          transaction,
        });
      } catch (notifErr) {
        console.warn("[Notification] Error creating BORROW_REQUEST_APPROVED notification:", notifErr.message);
      }

      return {
        message: "Request approved and copy reserved.",
        requestId,
        status: "Approved",
        borrowId: existingLoan.borrow_id,
        loan: existingLoan,
        copyId: existingLoan.copy_id,
        pickupDeadline: request.pickup_deadline,
      };
    }

    const eligibility = await checkBorrowEligibility(request.user_id, {
      transaction,
    });
    if (!eligibility.eligible) {
      throw new BorrowFlowError(
        409,
        "STUDENT_INELIGIBLE",
        "Student is ineligible to borrow.",
        { reasons: eligibility.reasons },
      );
    }

    // Re-verify same-book limit and max active borrows limit
    await lockStudentLimits(request.user_id, transaction);
    const requestQty = Math.max(1, Number(request.quantity ?? 1) || 1);
    const held = await countHeldItems(request.user_id, {
      bookId: request.book_id,
      excludeRequestId: request.request_id,
      transaction,
    });
    if (held.forBook + requestQty > MAX_COPIES_PER_BOOK) {
      throw new BorrowFlowError(
        409,
        "MAX_COPIES_PER_BOOK_EXCEEDED",
        `Limit reached: ${MAX_COPIES_PER_BOOK} ${MAX_COPIES_PER_BOOK === 1 ? "copy" : "copies"} per book.`,
      );
    }

    if (held.total + requestQty > MAX_ACTIVE_BORROWS) {
      throw new BorrowFlowError(
        409,
        "MAX_ACTIVE_BORROWS_EXCEEDED",
        `Student has reached the maximum allowed limit of ${MAX_ACTIVE_BORROWS} active book loans/requests.`,
      );
    }

    let chosenCopyId = copyId;
    if (chosenCopyId) {
      const copy = await BookCopy.findOne({
        where: { copy_id: chosenCopyId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (
        !copy ||
        String(copy.book_id) !== String(request.book_id) ||
        (copy.status !== "Available" && (!existingLoan || existingLoan.copy_id !== copy.copy_id)) ||
        copy.condition_status !== "Good"
      ) {
        throw new BorrowFlowError(
          409,
          "COPY_NOT_AVAILABLE",
          "Selected copy is not available or does not belong to this book.",
        );
      }
    } else {
      const availableCopy = await BookCopy.findOne({
        where: {
          book_id: request.book_id,
          status: "Available",
          condition_status: "Good",
        },
        order: [["copy_id", "ASC"]],
        transaction,
        lock: transaction.LOCK.UPDATE,
        skipLocked: true,
      });
      if (!availableCopy) {
        throw new BorrowFlowError(
          409,
          "NO_COPY_AVAILABLE",
          "No available good-condition copy found for this book.",
        );
      }
      chosenCopyId = availableCopy.copy_id;
    }

    let borrowedBook = existingLoan;
    if (borrowedBook) {
      if (borrowedBook.copy_id !== chosenCopyId) {
        await BookCopy.update(
          { status: "Available" },
          { where: { copy_id: borrowedBook.copy_id }, transaction },
        );
        dispatchQueueAfterCommit(transaction, request.book_id); // the swapped-out copy is free again
        await BookCopy.update(
          { status: "Reserved" },
          { where: { copy_id: chosenCopyId }, transaction },
        );
        await borrowedBook.update(
          { copy_id: chosenCopyId, assigned_by: reviewerId, assigned_at: new Date() },
          { transaction },
        );
      }
    } else {
      borrowedBook = await BorrowedBook.create(
        {
          request_id: request.request_id,
          book_id: request.book_id,
          copy_id: chosenCopyId,
          status: "Reserved",
          assigned_by: reviewerId,
          assigned_at: new Date(),
          due_date: null,
          issued_by: null,
        },
        { transaction },
      );

      await BookCopy.update(
        { status: "Reserved" },
        { where: { copy_id: chosenCopyId }, transaction },
      );
    }

    const pickupDeadline = new Date(
      Date.now() + PICKUP_WINDOW_DAYS * 24 * 60 * 60 * 1000,
    );
    await BorrowRequest.update(
      {
        status: "Approved",
        reviewed_by: reviewerId,
        reviewed_at: new Date(),
        pickup_deadline: pickupDeadline,
        remarks: remarks?.trim() || null,
      },
      {
        where: { request_id: requestId },
        fields: [
          "status",
          "reviewed_by",
          "reviewed_at",
          "pickup_deadline",
          "remarks",
        ],
        transaction,
      },
    );

    try {
      const book = await Book.findByPk(request.book_id, {
        attributes: ["title"],
        transaction,
      });
      const bookTitle = book?.title || "your requested book";
      const deadlineStr = formatNoticeDate(pickupDeadline);
      await createNotification({
        userId: request.user_id,
        type: "BORROW_REQUEST_APPROVED",
        title: "Request approved",
        message: `Your request for "${bookTitle}" was approved. Pick it up by ${deadlineStr} at the library.`,
        relatedEntityType: "BORROWING_REQUEST",
        relatedEntityId: requestId,
        transaction,
      });
    } catch (notifErr) {
      console.warn("[Notification] Error creating BORROW_REQUEST_APPROVED notification:", notifErr.message);
    }

    return {
      message: "Request approved and copy reserved.",
      requestId,
      status: "Approved",
      borrowId: borrowedBook.borrow_id,
      loan: borrowedBook,
      copyId: chosenCopyId,
      pickupDeadline,
    };
  });
}

/**
 * Step 4: Librarian marks a reserved loan picked up (Confirm Handover).
 * Accepts either borrowId (from borrowed_books) or requestId (from borrow_requests).
 */
export async function pickupBook(args) {
  try {
    return await pickupBookTx(args);
  } catch (err) {
    // Expire in its own committed step (releases the copy, serves the queue), then report the error.
    if (err?.code === "PICKUP_EXPIRED") await expireStalePickups();
    throw err;
  }
}

async function pickupBookTx({ borrowId, requestId, issuerId, copyBarcode }) {
  return withActor(issuerId, async (transaction) => {
    let loan;
    if (borrowId) {
      loan = await BorrowedBook.findByPk(borrowId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
    } else if (requestId) {
      loan = await BorrowedBook.findOne({
        where: { request_id: requestId, status: "Reserved" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      // Fallback if loan already transitioned
      if (!loan) {
        loan = await BorrowedBook.findOne({
          where: { request_id: requestId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
      }
    }

    if (!loan) {
      throw new BorrowFlowError(404, "LOAN_NOT_FOUND", "Borrowed book record not found.");
    }

    const request = await BorrowRequest.findByPk(loan.request_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!request) {
      throw new BorrowFlowError(
        404,
        "REQUEST_NOT_FOUND",
        "Associated borrow request not found.",
      );
    }

    const loans = await BorrowedBook.findAll({
      where: { request_id: request.request_id, status: "Reserved" },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const copies = await BookCopy.findAll({
      where: { copy_id: { [Op.in]: loans.map((l) => l.copy_id) } },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const copy = copies[0];
    if (!copy || loans.length === 0) {
      throw new BorrowFlowError(
        404,
        "COPY_NOT_FOUND",
        "Associated book copy not found.",
      );
    }

    if (loan.status !== "Reserved" || request.status !== "Approved") {
      throw new BorrowFlowError(
        409,
        "INVALID_STATUS",
        "Loan is not in Reserved status or request is not Approved.",
      );
    }

    // Optional barcode verification (e.g. from scanner): accept any copy reserved under this request
    if (copyBarcode && typeof copyBarcode === "string" && copyBarcode.trim()) {
      const scanned = copyBarcode.trim().toUpperCase();
      const matched = copies.some((c) => (
        (c.barcode && c.barcode.trim().toUpperCase() === scanned) ||
        (c.accession_no && c.accession_no.trim().toUpperCase() === scanned)
      ));
      if (!matched) {
        throw new BorrowFlowError(
          422,
          "BARCODE_MISMATCH",
          "The scanned barcode does not match the assigned book copy.",
        );
      }
    }

    if (
      request.pickup_deadline &&
      new Date() > new Date(request.pickup_deadline)
    ) {
      // Throwing rolls this transaction back; the expiry itself is committed below.
      throw new BorrowFlowError(
        409,
        "PICKUP_EXPIRED",
        "The pickup deadline has passed; this reservation has expired.",
      );
    }

    const eligibility = await checkBorrowEligibility(request.user_id, {
      transaction,
    });
    if (!eligibility.eligible) {
      throw new BorrowFlowError(
        409,
        "STUDENT_INELIGIBLE",
        "Student is ineligible for book pickup release.",
        { reasons: eligibility.reasons },
      );
    }

    const now = new Date();
    const dueDateStr = addDays(todayInLibraryTz(), Number(request.requested_days));

    for (const reservedLoan of loans) {
      await reservedLoan.update(
        {
          status: "Borrowed",
          borrow_date: now,
          due_date: dueDateStr,
          issued_by: issuerId,
          picked_up_at: now,
        },
        { transaction },
      );
    }

    for (const reservedCopy of copies) {
      await reservedCopy.update({ status: "Borrowed" }, { transaction });
    }

    await BorrowRequest.update(
      { status: "Fulfilled" },
      {
        where: { request_id: request.request_id },
        fields: ["status"],
        transaction,
      },
    );
    await closeReadyReservation({
      requestId: request.request_id, userId: request.user_id, bookId: request.book_id, status: "Fulfilled", remarks: "Picked up", transaction,
    });

    try {
      const book = await Book.findByPk(request.book_id, {
        attributes: ["title"],
        transaction,
      });
      const bookTitle = book?.title || "your book";
      const dueFormatted = formatNoticeDate(dueDateStr);
      await createNotification({
        userId: request.user_id,
        type: "LOAN_ISSUED",
        title: "Book issued",
        message: `You borrowed "${bookTitle}". It is due on ${dueFormatted}.`,
        relatedEntityType: "LOAN",
        relatedEntityId: loan.borrow_id,
        transaction,
      });
    } catch (notifErr) {
      console.warn("[Notification] Error creating LOAN_ISSUED notification:", notifErr.message);
    }

    return {
      message: "Book pickup confirmed successfully.",
      id: loan.borrow_id,
      borrowId: loan.borrow_id,
      requestId: request.request_id,
      copyId: copy.copy_id,
      accessionNo: copy.accession_no,
      shelfLocation: copy.shelf_location,
      copy: {
        id: String(copy.copy_id),
        copyId: copy.copy_id,
        accessionNo: copy.accession_no,
        shelfLocation: copy.shelf_location,
        status: copy.status,
        conditionStatus: copy.condition_status,
      },
      borrowDate: now,
      dueAt: dueDateStr,
      dueDate: dueDateStr,
      status: "Borrowed",
    };
  });
}

/**
 * Step 4b: Librarian rejects a reserved pickup handover.
 * Releases the reserved copy back to 'Available' and cancels the loan.
 */
export async function rejectPickupBook({ borrowId, requestId, staffId, remarks, reasonCode }) {
  if (!remarks || typeof remarks !== "string" || !remarks.trim()) {
    throw new BorrowFlowError(400, "REMARKS_REQUIRED", "Rejection remarks/reason is required.");
  }
  const cleanRemarks = remarks.trim();

  return withActor(staffId, async (transaction) => {
    let loan;
    if (borrowId) {
      loan = await BorrowedBook.findByPk(borrowId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
    } else if (requestId) {
      loan = await BorrowedBook.findOne({
        where: { request_id: requestId, status: "Reserved" },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!loan) {
        loan = await BorrowedBook.findOne({
          where: { request_id: requestId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
      }
    }

    if (!loan) {
      throw new BorrowFlowError(404, "LOAN_NOT_FOUND", "Borrowed book record not found.");
    }

    const request = await BorrowRequest.findByPk(loan.request_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!request) {
      throw new BorrowFlowError(
        404,
        "REQUEST_NOT_FOUND",
        "Associated borrow request not found.",
      );
    }

    const loansToCancel = await BorrowedBook.findAll({
      where: { request_id: request.request_id, status: "Reserved" },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (loan.status !== "Reserved" || request.status !== "Approved") {
      throw new BorrowFlowError(
        409,
        "INVALID_STATUS",
        "Only an approved and reserved pickup request can be rejected at handover.",
      );
    }

    // Cancel all reserved loan records and release all copies back to Available
    for (const reservedLoan of loansToCancel) {
      await reservedLoan.update({ status: "Cancelled" }, { transaction });
      await BookCopy.update(
        { status: "Available" },
        { where: { copy_id: reservedLoan.copy_id }, transaction },
      );
    }

    const formattedRemarks = reasonCode && reasonCode !== cleanRemarks
      ? `[${reasonCode}] ${cleanRemarks}`
      : cleanRemarks;

    // Reject request
    await BorrowRequest.update(
      {
        status: "Rejected",
        remarks: formattedRemarks,
        reviewed_by: staffId,
        reviewed_at: new Date(),
      },
      {
        where: { request_id: request.request_id },
        fields: ["status", "remarks", "reviewed_by", "reviewed_at"],
        transaction,
      },
    );
    await closeReadyReservation({
      requestId: request.request_id, userId: request.user_id, bookId: request.book_id, status: "Cancelled", remarks: "Handover rejected", transaction,
    });

    try {
      const book = await Book.findByPk(request.book_id, {
        attributes: ["title"],
        transaction,
      });
      const bookTitle = book?.title || "your requested book";
      await createNotification({
        userId: request.user_id,
        type: "HANDOVER_REJECTED",
        title: "Handover not possible",
        message: `The library could not release "${bookTitle}": ${cleanRemarks}. Contact the library for next steps.`,
        relatedEntityType: "BORROWING_REQUEST",
        relatedEntityId: request.request_id,
        transaction,
      });
    } catch (notifErr) {
      console.warn("[Notification] Error creating HANDOVER_REJECTED notification:", notifErr.message);
    }

    dispatchQueueAfterCommit(transaction, request.book_id);

    return {
      message: "Pickup request rejected successfully. The assigned copy has been released.",
      requestId: request.request_id,
      borrowId: loan.borrow_id,
      copyId: loan.copy_id,
      status: "Rejected",
      copyStatus: "Available",
      remarks: formattedRemarks,
    };
  });
}

/**
 * Step 4 check: Librarian performs pre-pickup check (read only).
 */
export async function getPickupCheck(borrowId) {
  await expireStalePickups();

  let loan = await BorrowedBook.findByPk(borrowId, {
    include: [
      {
        model: BorrowRequest,
        as: "request",
        attributes: [
          "request_id",
          "user_id",
          "status",
          "pickup_deadline",
          "requested_days",
        ],
      },
      {
        model: BookCopy,
        as: "copy",
        attributes: ["copy_id", "accession_no", "shelf_location", "condition_status", "status"],
      },
    ],
  });

  if (!loan) {
    // Also check if borrowId was actually a request_id
    loan = await BorrowedBook.findOne({
      where: { request_id: borrowId, status: "Reserved" },
      include: [
        {
          model: BorrowRequest,
          as: "request",
          attributes: [
            "request_id",
            "user_id",
            "status",
            "pickup_deadline",
            "requested_days",
          ],
        },
        {
          model: BookCopy,
          as: "copy",
          attributes: ["copy_id", "accession_no", "shelf_location", "condition_status", "status"],
        },
      ],
    });
  }

  if (!loan) {
    throw new BorrowFlowError(404, "LOAN_NOT_FOUND", "Borrowed book record not found.");
  }

  const request = loan.request;
  if (!request) {
    throw new BorrowFlowError(
      404,
      "REQUEST_NOT_FOUND",
      "Associated borrow request not found.",
    );
  }

  const eligibility = await checkBorrowEligibility(request.user_id);

  const activeTerm = await getActiveTerm({ attributes: ["term_id", "term_name"] });

  let verificationSummary = null;
  if (activeTerm) {
    const v = await StudentVerification.findOne({
      where: { user_id: request.user_id, term_id: activeTerm.term_id },
      attributes: ["status", "valid_from", "valid_until", "remarks"],
    });
    if (v) {
      verificationSummary = {
        term_name: activeTerm.term_name,
        status: v.status,
        valid_from: v.valid_from,
        valid_until: v.valid_until,
      };
    } else {
      verificationSummary = {
        term_name: activeTerm.term_name,
        status: "Missing",
      };
    }
  }

  const penaltiesRows = await sequelize.query(
    `SELECT penalty_id, borrow_id, penalty_type, amount, amount_paid, balance, status
     FROM public.v_user_active_penalties
     WHERE user_id = :userId`,
    {
      replacements: { userId: request.user_id },
      type: QueryTypes.SELECT,
    },
  );

  const totalBalance = penaltiesRows.reduce(
    (sum, p) => sum + Number(p.balance || 0),
    0,
  );

  const isExpired =
    request.pickup_deadline && new Date() > new Date(request.pickup_deadline);
  const canRelease =
    eligibility.eligible &&
    loan.status === "Reserved" &&
    request.status === "Approved" &&
    !isExpired;

  return {
    can_release: canRelease,
    reasons: eligibility.reasons,
    copy: loan.copy
      ? {
          id: String(loan.copy.copy_id),
          copyId: loan.copy.copy_id,
          accessionNo: loan.copy.accession_no,
          shelfLocation: loan.copy.shelf_location,
          status: loan.copy.status,
          conditionStatus: loan.copy.condition_status,
        }
      : null,
    copyId: loan.copy?.copy_id ?? loan.copy_id,
    accessionNo: loan.copy?.accession_no ?? null,
    shelfLocation: loan.copy?.shelf_location ?? null,
    penalties: {
      list: penaltiesRows,
      total_balance: Number(totalBalance.toFixed(2)),
    },
    verification: verificationSummary,
    pickup_deadline: request.pickup_deadline,
  };
}

/**
 * Endpoint 2: Student lists own borrow requests.
 */
export async function listMyBorrowRequests(userId, { page = 1, limit = 10 }) {
  await expireStalePickups();
  const offset = (page - 1) * limit;

  const { count, rows } = await BorrowRequest.findAndCountAll({
    where: { user_id: userId },
    include: [
      {
        model: Book,
        as: "book",
        attributes: ["book_id", "title"],
        include: [
          {
            model: Author,
            as: "author",
            attributes: ["author_id", "first_name", "last_name"],
          },
        ],
      },
    ],
    order: [
      ["request_date", "DESC"],
      ["request_id", "DESC"],
    ],
    limit,
    offset,
  });

  const formatted = rows.map((reqRow) => ({
    id: reqRow.request_id,
    bookId: reqRow.book_id,
    bookTitle: reqRow.book?.title || null,
    author: reqRow.book?.author
      ? `${reqRow.book.author.first_name} ${reqRow.book.author.last_name}`
      : null,
    requestedDurationDays: reqRow.requested_days,
    quantity: Number(reqRow.quantity ?? 1),
    requestedAt: reqRow.request_date,
    status: reqRow.status,
    remarks: reqRow.remarks,
    decisionReason: reqRow.remarks,
    pickupDeadline: reqRow.pickup_deadline,
  }));

  return {
    requests: formatted,
    pagination: {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
    },
  };
}

// iLike pattern for a user-typed term: %, _ and \ must match literally.
function likePattern(term) {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}

// Student name search over the joined `user` row; `alias` is Sequelize's alias for that join.
function fullNameLike(alias, pattern) {
  return sequelize.where(
    sequelize.fn(
      "concat_ws",
      " ",
      sequelize.literal(`"${alias}"."first_name"`),
      sequelize.literal(`"${alias}"."last_name"`),
    ),
    { [Op.iLike]: pattern },
  );
}

/**
 * Endpoint 3: Staff view of borrow requests, newest first (id breaks ties so paging never repeats
 * or skips a row). `statuses` defaults to Pending; `search` matches student name or number, book
 * title and the reserved copy's accession number; `id` narrows to one request.
 */
export async function listBorrowRequestsQueue({
  statuses,
  search,
  id,
  page = 1,
  limit = 10,
}) {
  await expireStalePickups();
  const offset = (page - 1) * limit;

  const where = { status: { [Op.in]: statuses?.length ? statuses : ["Pending"] } };
  if (id) where.request_id = id;
  if (search) {
    const pattern = likePattern(search);
    where[Op.and] = [
      {
        [Op.or]: [
          { "$student.student_number$": { [Op.iLike]: pattern } },
          { "$book.title$": { [Op.iLike]: pattern } },
          // A request can hold several copies: match any of them without joining them into the page query.
          {
            request_id: {
              [Op.in]: sequelize.literal(`(SELECT bb.request_id FROM borrowed_books bb
                JOIN book_copies c ON c.copy_id = bb.copy_id
                WHERE bb.status <> 'Cancelled' AND c.accession_no ILIKE ${sequelize.escape(pattern)})`),
            },
          },
          { "$student.user.first_name$": { [Op.iLike]: pattern } },
          { "$student.user.last_name$": { [Op.iLike]: pattern } },
          fullNameLike("student->user", pattern),
        ],
      },
    ];
  }

  const { count, rows } = await BorrowRequest.findAndCountAll({
    where,
    distinct: true,
    col: "request_id",
    include: [
      {
        model: Book,
        as: "book",
        required: true,
        attributes: ["book_id", "title", "isbn", "cover_image"],
      },
      {
        model: Student,
        as: "student",
        required: true,
        attributes: [
          "user_id",
          "student_number",
          "college",
          "course",
          "year_level",
        ],
        include: [
          {
            model: User,
            as: "user",
            required: true,
            attributes: ["user_id", "first_name", "last_name", "email"],
          },
        ],
      },
    ],
    order: [
      ["request_date", "DESC"],
      ["request_id", "DESC"],
    ],
    limit,
    offset,
  });

  // Copies load apart from the page query: joined in, a multi-copy request came back once per copy.
  // A cancelled loan no longer holds its copy.
  const heldCopies = rows.length
    ? await BorrowedBook.findAll({
        where: { request_id: { [Op.in]: rows.map((r) => r.request_id) }, status: { [Op.ne]: "Cancelled" } },
        attributes: ["borrow_id", "copy_id", "request_id"],
        include: [{ model: BookCopy, as: "copy", attributes: ["copy_id", "accession_no"] }],
        order: [["borrow_id", "ASC"]],
      })
    : [];
  const firstHeld = new Map();
  for (const bb of heldCopies) if (!firstHeld.has(String(bb.request_id))) firstHeld.set(String(bb.request_id), bb);

  const requestsWithEligibility = await Promise.all(
    rows.map(async (row) => {
      const eligibility = await checkBorrowEligibility(row.user_id);
      return {
        id: row.request_id,
        userId: row.user_id,
        bookId: row.book_id,
        requestedDurationDays: row.requested_days,
        quantity: Number(row.quantity ?? 1),
        requestedAt: row.request_date,
        status: row.status,
        reviewedBy: row.reviewed_by,
        reviewedAt: row.reviewed_at,
        pickupDeadline: row.pickup_deadline,
        decisionReason: row.remarks,
        remarks: row.remarks,
        borrowId: firstHeld.get(String(row.request_id))?.borrow_id ?? null,
        copy: firstHeld.get(String(row.request_id))?.copy
          ? {
              id: firstHeld.get(String(row.request_id)).copy.copy_id,
              accessionNo: firstHeld.get(String(row.request_id)).copy.accession_no,
            }
          : null,
        book: row.book
          ? {
              id: row.book.book_id,
              title: row.book.title,
              isbn: row.book.isbn,
            }
          : null,
        student: row.student
          ? {
              id: row.student.user_id,
              userId: row.student.user_id,
              name: row.student.user
                ? `${row.student.user.first_name} ${row.student.user.last_name}`
                : null,
              studentNumber: row.student.student_number,
              college: row.student.college,
              program: row.student.course,
              course: row.student.course,
              yearLevel: row.student.year_level,
            }
          : null,
        eligibility: {
          eligible: eligibility.eligible,
          reasonCodes: eligibility.reasons.map((r) => r.code),
          reasons: eligibility.reasons,
        },
      };
    }),
  );

  return {
    requests: requestsWithEligibility,
    pagination: {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
    },
  };
}

/**
 * Endpoint 4: Available copies of requested book for selection.
 */
export async function getAvailableCopiesForRequest(requestId) {
  const request = await BorrowRequest.findByPk(requestId, {
    attributes: ["request_id", "book_id"],
  });
  if (!request) {
    throw new BorrowFlowError(404, "REQUEST_NOT_FOUND", "Borrow request not found.");
  }

  const copies = await BookCopy.findAll({
    where: {
      book_id: request.book_id,
      status: "Available",
      condition_status: "Good",
    },
    attributes: ["copy_id", "accession_no", "shelf_location"],
    order: [["copy_id", "ASC"]],
  });

  return copies;
}

/**
 * Endpoint 6: Student lists own loans.
 */
export async function listMyBorrowedBooks(userId, { status }) {
  await expireStalePickups();

  const loanWhere = {};
  if (status) loanWhere.status = status;

  const loans = await BorrowedBook.findAll({
    where: loanWhere,
    include: [
      {
        model: BorrowRequest,
        as: "request",
        where: { user_id: userId },
        attributes: [
          "request_id",
          "user_id",
          "pickup_deadline",
          "requested_days",
        ],
        required: true,
      },
      {
        model: Book,
        as: "book",
        attributes: ["book_id", "title", "cover_image"],
        include: [
          {
            model: Author,
            as: "author",
            attributes: ["author_id", "first_name", "last_name"],
          },
        ],
      },
      {
        model: BookCopy,
        as: "copy",
        attributes: ["copy_id", "accession_no", "shelf_location"],
      },
      {
        model: Renewal,
        as: "renewals",
        attributes: ["renewal_id", "renewal_status"],
      },
    ],
    order: [["borrow_id", "DESC"]],
  });

  const todayStr = todayInLibraryTz();

  return loans.map((loan) => {
    let daysRemaining = null;
    let isOverdue = false;

    if (loan.status === "Borrowed" && loan.due_date) {
      daysRemaining = daysBetween(todayStr, loan.due_date);
      isOverdue = loan.due_date < todayStr;
    }

    const renewedCount = (loan.renewals || []).filter(
      (r) => r.renewal_status === "Approved",
    ).length;

    return {
      id: loan.borrow_id,
      borrowId: loan.borrow_id,
      bookId: loan.book_id,
      book: {
        id: loan.book?.book_id,
        title: loan.book?.title,
        coverImageUrl: toCoverUrl(loan.book?.book_id, loan.book?.cover_image),
        author: loan.book?.author
          ? `${loan.book.author.first_name} ${loan.book.author.last_name}`
          : null,
      },
      copyId: loan.copy_id,
      accessionNo: loan.copy?.accession_no,
      shelfLocation: loan.copy?.shelf_location,
      status: loan.status,
      pickupDeadline:
        loan.status === "Reserved" ? loan.request?.pickup_deadline : null,
      borrowedAt: loan.borrow_date,
      borrowDate: loan.borrow_date,
      dueAt: loan.due_date,
      dueDate: loan.due_date,
      daysRemaining,
      isOverdue,
      renewedCount,
    };
  });
}

// Shared by the staff loans list and the demo simulation, so both return the same row shape.
export const STAFF_LOAN_ROW_INCLUDE = [
  {
    model: BorrowRequest,
    as: "request",
    required: true,
    attributes: [
      "request_id",
      "user_id",
      "pickup_deadline",
      "requested_days",
    ],
    include: [
      {
        model: Student,
        as: "student",
        required: true,
        attributes: [
          "user_id",
          "student_number",
          "college",
          "course",
          "year_level",
        ],
        include: [
          {
            model: User,
            as: "user",
            required: true,
            attributes: ["user_id", "first_name", "last_name", "email"],
          },
        ],
      },
    ],
  },
  {
    model: Book,
    as: "book",
    required: true,
    attributes: ["book_id", "title", "isbn", "cover_image"],
  },
  {
    model: BookCopy,
    as: "copy",
    required: true,
    attributes: ["copy_id", "accession_no", "shelf_location"],
  },
];

export function formatStaffLoanRow(loan) {
  const student = loan.request?.student;
  const user = student?.user;
  return {
    id: loan.borrow_id,
    borrowId: loan.borrow_id,
    requestId: loan.request_id,
    status: loan.status,
    borrowedAt: loan.borrow_date,
    borrowDate: loan.borrow_date,
    dueAt: loan.due_date,
    dueDate: loan.due_date,
    pickupDeadline: loan.request?.pickup_deadline,
    book: {
      id: loan.book?.book_id,
      title: loan.book?.title,
      isbn: loan.book?.isbn,
      coverImageUrl: toCoverUrl(loan.book?.book_id, loan.book?.cover_image),
    },
    copy: {
      id: loan.copy?.copy_id,
      accessionNo: loan.copy?.accession_no,
      shelfLocation: loan.copy?.shelf_location,
    },
    student: {
      id: student?.user_id,
      userId: student?.user_id,
      studentNumber: student?.student_number,
      name: user ? `${user.first_name} ${user.last_name}` : null,
      email: user?.email,
    },
  };
}

/**
 * Endpoint 7: Staff lists loans (Reserved, Borrowed). Searchable.
 */
export async function listBorrowedBooksStaff({
  statuses,
  search,
  page = 1,
  limit = 10,
}) {
  await expireStalePickups();
  const offset = (page - 1) * limit;

  const where = {};
  if (statuses?.length) where.status = { [Op.in]: statuses };
  if (search) {
    const pattern = likePattern(search);
    where[Op.and] = [
      {
        [Op.or]: [
          { "$request.student.student_number$": { [Op.iLike]: pattern } },
          { "$request.student.user.first_name$": { [Op.iLike]: pattern } },
          { "$request.student.user.last_name$": { [Op.iLike]: pattern } },
          fullNameLike("request->student->user", pattern),
          { "$copy.accession_no$": { [Op.iLike]: pattern } },
          { "$book.title$": { [Op.iLike]: pattern } },
        ],
      },
    ];
  }

  const { count, rows } = await BorrowedBook.findAndCountAll({
    where,
    include: STAFF_LOAN_ROW_INCLUDE,
    order: [["borrow_id", "DESC"]],
    limit,
    offset,
  });

  const formatted = rows.map(formatStaffLoanRow);

  return {
    loans: formatted,
    pagination: {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
    },
  };
}
