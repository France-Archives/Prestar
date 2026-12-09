// Server/services/dashboardMetricsService.js
import { QueryTypes } from "sequelize";
import { sequelize } from "../models/index.js";
import { daysBetween, todayInLibraryTz } from "../utils/libraryDate.js";

const COPY_STATUSES = ["Available", "Borrowed", "Reserved", "Maintenance", "Lost", "Withdrawn"]; // = chk_copy_status

/** Returns copy counts keyed by normalized uppercase status (AVAILABLE, BORROWED, ...). */
export async function getCopiesByStatus() {
  const rows = await sequelize.query(
    `SELECT status, COUNT(*)::int AS count FROM book_copies GROUP BY status ORDER BY status`,
    { type: QueryTypes.SELECT },
  );

  const copiesByStatus = {};
  for (const s of COPY_STATUSES) {
    copiesByStatus[s.toUpperCase().replace(/\s+/g, "_")] = 0;
  }
  for (const row of rows) {
    const key = String(row.status).toUpperCase().replace(/\s+/g, "_");
    copiesByStatus[key] = Number(row.count) || 0;
  }
  return copiesByStatus;
}

/** Returns loans issued and returns per day for the last N days ending today (library timezone). */
export async function getActivityLastNDays(days = 7) {
  const safeDays = Math.max(1, Math.min(90, Number(days) || 7));
  const lookback = `${safeDays - 1} days`;
  const today = todayInLibraryTz();
  const rows = await sequelize.query(
    `WITH days AS (
       SELECT generate_series(
         CAST(:today AS date) - CAST(:lookback AS interval),
         CAST(:today AS date),
         INTERVAL '1 day'
       )::date AS day
     )
     SELECT
       d.day::text AS date,
       COALESCE((
         SELECT COUNT(*)::int FROM borrowed_books bb
         WHERE bb.borrow_date::date = d.day AND bb.status IN ('Borrowed', 'Returned')
       ), 0) AS "loansIssued",
       COALESCE((
         SELECT COUNT(*)::int FROM returned_books rb
         WHERE rb.return_date::date = d.day
       ), 0) AS returns
     FROM days d
     ORDER BY d.day ASC`,
    { replacements: { today, lookback }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => ({
    date: String(row.date),
    loansIssued: Number(row.loansIssued) || 0,
    returns: Number(row.returns) || 0,
  }));
}

/** Returns loans issued and returns per day for the last 7 days ending today (library timezone). */
export async function getActivityLast7Days() {
  return getActivityLastNDays(7);
}

/**
 * Returns real COR verification summary for the Pending COR card:
 * - pending / approved / rejected counts
 * - oldestWaitingDays (days since oldest pending submitted_at, or null if none pending)
 * - submissionsLast7Days (7-day series of COR submissions per day)
 */
export async function getCorSummary() {
  const today = todayInLibraryTz();
  const [statusRows, oldestRows, submissionRows] = await Promise.all([
    sequelize.query(
      `SELECT status, COUNT(*)::int AS count
       FROM student_verifications
       WHERE status IN ('Pending', 'Approved', 'Rejected')
       GROUP BY status`,
      { type: QueryTypes.SELECT },
    ),
    sequelize.query(
      `SELECT MIN(submitted_at) AS oldest_submitted_at
       FROM student_verifications
       WHERE status = 'Pending'`,
      { type: QueryTypes.SELECT },
    ),
    sequelize.query(
      `WITH days AS (
         SELECT generate_series(
           CAST(:today AS date) - INTERVAL '6 days',
           CAST(:today AS date),
           INTERVAL '1 day'
         )::date AS day
       )
       SELECT
         d.day::text AS date,
         COALESCE((
           SELECT COUNT(*)::int FROM student_verifications sv
           WHERE sv.submitted_at::date = d.day
         ), 0) AS count
       FROM days d
       ORDER BY d.day ASC`,
      { replacements: { today }, type: QueryTypes.SELECT },
    ),
  ]);

  let pending = 0;
  let approved = 0;
  let rejected = 0;
  for (const row of statusRows) {
    if (row.status === "Pending") pending = Number(row.count) || 0;
    else if (row.status === "Approved") approved = Number(row.count) || 0;
    else if (row.status === "Rejected") rejected = Number(row.count) || 0;
  }

  const oldestAt = oldestRows[0]?.oldest_submitted_at ?? null;
  const oldestWaitingDays = pending > 0 && oldestAt
    ? Math.max(0, daysBetween(oldestAt, today))
    : null;

  return {
    pending,
    approved,
    rejected,
    oldestWaitingDays,
    submissionsLast7Days: submissionRows.map((row) => ({
      date: String(row.date),
      count: Number(row.count) || 0,
    })),
  };
}
