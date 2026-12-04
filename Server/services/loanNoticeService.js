// Server/services/loanNoticeService.js
// Daily loan reminders, run from server.js housekeeping.
// Overdue is not a loan status (borrowed_books.status has no 'Overdue'): a loan is overdue when it
// is still 'Borrowed' and its due_date has passed, so nothing is marked here, only notified.
import { QueryTypes } from "sequelize";
import { sequelize } from "../models/index.js";
import { OVERDUE_GRACE_DAYS } from "../config/libraryRules.js";
import { libraryDate } from "../utils/libraryDate.js";

// Unique indexes keep each notice idempotent across runs, restarts and servers:
// uq_notifications_due_soon (once per loan per due date, since a renewal moves the due date)
// and uq_notifications_loan_overdue (once per loan).
function insertLoanNotices({ type, title, message, dueDateCondition, conflictKey, today }) {
  return sequelize.query(
    `INSERT INTO public.notifications (user_id, type, title, message, related_entity_type, related_entity_id, loan_due_date)
     SELECT br.user_id, :type, :title, ${message}, 'LOAN', bb.borrow_id, bb.due_date
       FROM public.borrowed_books bb
       JOIN public.borrow_requests br ON br.request_id = bb.request_id
       JOIN public.books b ON b.book_id = bb.book_id
      WHERE bb.status = 'Borrowed' AND ${dueDateCondition}
     ON CONFLICT (${conflictKey})
       WHERE type = :type AND related_entity_type = 'LOAN'
     DO NOTHING
     RETURNING notification_id`,
    { replacements: { type, title, today, grace: OVERDUE_GRACE_DAYS }, type: QueryTypes.SELECT },
  );
}

/**
 * Sends a DUE_SOON notice (again after a renewal moves the due date) the day before a loan is due (or on the due day if that run was missed)
 * and a LOAN_OVERDUE notice once it is past due. Returns how many of each were sent.
 * @param {Date} [asOf]
 */
export async function sendLoanNotices(asOf = new Date()) {
  const today = libraryDate(asOf); // same library-local "today" as the eligibility checks
  const dueSoon = await insertLoanNotices({
    type: "DUE_SOON",
    title: "Book due soon",
    message: `'Your loan of "' || b.title || '" is due on ' || to_char(bb.due_date, 'Mon DD, YYYY') || '. Please return or renew it on time.'`,
    dueDateCondition: "bb.due_date BETWEEN CAST(:today AS date) AND CAST(:today AS date) + 1",
    conflictKey: "related_entity_id, loan_due_date",
    today,
  });
  const overdue = await insertLoanNotices({
    type: "LOAN_OVERDUE",
    title: "Book overdue",
    message: `'Your loan of "' || b.title || '" was due on ' || to_char(bb.due_date, 'Mon DD, YYYY') || '. Please return it. Loans more than ' || CAST(:grace AS int) || ' days overdue block new borrowing and renewals.'`,
    dueDateCondition: "bb.due_date < CAST(:today AS date)",
    conflictKey: "related_entity_id",
    today,
  });
  return { dueSoon: dueSoon.length, overdue: overdue.length };
}
