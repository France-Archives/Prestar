// Server/services/staffDashboardService.js
import { Op, QueryTypes } from "sequelize";
import {
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Reservation,
  Student,
  StudentVerification,
  User,
  sequelize,
} from "../models/index.js";
import { daysBetween, todayInLibraryTz } from "../utils/libraryDate.js";
import { toCoverUrl } from "../utils/coverUrl.js";
import { getActivityLast7Days, getActivityLastNDays, getCopiesByStatus, getCorSummary } from "./dashboardMetricsService.js";
import { getUserAccess, hasStaffAccess } from "./rbacService.js";

const toId = (value) => String(value);

function studentRef(user, student) {
  return {
    id: toId(user.user_id),
    studentNumber: student?.student_number ?? "",
    firstName: user.first_name,
    lastName: user.last_name,
  };
}

function copyRef(copy) {
  if (!copy) return null;
  return {
    id: toId(copy.copy_id),
    barcode: copy.accession_no,
  };
}

function overdueDays(dueDateValue) {
  if (!dueDateValue) return 0;
  return Math.max(0, daysBetween(dueDateValue, todayInLibraryTz()));
}

/**
 * Returns books awaiting release (approved / on-hold borrow requests and ready reservations)
 */
export async function getBooksToReleaseList({ search = "" } = {}) {
  // 1) Books to release: Approved borrow requests
  const approvedRequests = await BorrowRequest.findAll({
    where: {
      status: "Approved",
    },
    include: [
      {
        model: Book,
        as: "book",
        attributes: ["book_id", "title", "cover_image"],
      },
      {
        model: Student,
        as: "student",
        attributes: ["user_id", "student_number"],
        include: [
          {
            model: User,
            as: "user",
            attributes: ["user_id", "first_name", "last_name"],
          },
        ],
      },
    ],
    order: [["pickup_deadline", "ASC"]],
  });

  const requestIds = approvedRequests.map((r) => r.request_id);
  const borrowedBooks = requestIds.length > 0
    ? await BorrowedBook.findAll({
        where: { request_id: { [Op.in]: requestIds }, status: "Reserved" },
        include: [{ model: BookCopy, as: "copy", attributes: ["copy_id", "accession_no", "shelf_location"] }],
      })
    : [];
  const borrowedByRequestId = new Map();
  for (const bb of borrowedBooks) {
    const key = String(bb.request_id);
    if (!borrowedByRequestId.has(key)) borrowedByRequestId.set(key, []);
    borrowedByRequestId.get(key).push(bb);
  }

  const booksToRelease = approvedRequests.map((r) => {
    const bbs = borrowedByRequestId.get(String(r.request_id)) ?? [];
    const copy = bbs[0]?.copy;
    const copies = bbs
      .filter((bb) => bb.copy)
      .map((bb) => ({
        id: toId(bb.copy.copy_id),
        barcode: bb.copy.accession_no,
        section: null,
        shelfCode: null,
        levelOrRow: null,
        locationNotes: null,
        shelfLocation: bb.copy.shelf_location ?? null,
      }));
    return {
      requestId: toId(r.request_id),
      reservationId: null,
      quantity: Number(r.quantity ?? (copies.length || 1)),
      student: studentRef(r.student?.user ?? {}, r.student),
      book: { id: toId(r.book_id), title: r.book?.title ?? "", coverImageUrl: toCoverUrl(r.book_id, r.book?.cover_image) },
      copy: copy
        ? {
            id: toId(copy.copy_id),
            barcode: copy.accession_no,
            section: null,
            shelfCode: null,
            levelOrRow: null,
            locationNotes: null,
            shelfLocation: copy.shelf_location ?? null,
          }
        : { id: "", barcode: "", section: null, shelfCode: null, levelOrRow: null, locationNotes: null, shelfLocation: null },
      copies,
      requestedDurationDays: r.requested_days ?? null,
      approvedAt: r.reviewed_at,
      pickupDeadline: r.pickup_deadline,
      status: "APPROVED",
    };
  });

  // 2) Offered reservations with "Ready" status
  const offeredReservations = await Reservation.findAll({
    where: { status: "Ready" },
    include: [
      { model: Book, as: "book", attributes: ["book_id", "title", "cover_image"] },
      {
        model: User,
        as: "student",
        attributes: ["user_id", "first_name", "last_name"],
        include: [{ model: Student, as: "student", attributes: ["user_id", "student_number"] }],
      },
    ],
    order: [["reservation_date", "ASC"]],
  });

  for (const r of offeredReservations) {
    booksToRelease.push({
      requestId: "",
      reservationId: toId(r.reservation_id),
      quantity: 1,
      student: {
        id: toId(r.student?.user_id ?? ""),
        studentNumber: r.student?.student?.student_number ?? "",
        firstName: r.student?.first_name ?? "",
        lastName: r.student?.last_name ?? "",
      },
      book: { id: toId(r.book_id), title: r.book?.title ?? "", coverImageUrl: toCoverUrl(r.book_id, r.book?.cover_image) },
      copy: { id: "", barcode: "", section: null, shelfCode: null, levelOrRow: null, locationNotes: null, shelfLocation: null },
      requestedDurationDays: null,
      approvedAt: null,
      pickupDeadline: r.expires_at,
      status: "OFFERED",
    });
  }

  booksToRelease.sort((a, b) => {
    const da = a.pickupDeadline == null ? null : new Date(a.pickupDeadline).getTime();
    const db = b.pickupDeadline == null ? null : new Date(b.pickupDeadline).getTime();
    if (da == null || Number.isNaN(da)) return db == null || Number.isNaN(db) ? 0 : -1;
    if (db == null || Number.isNaN(db)) return 1;
    return da - db;
  });

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    return booksToRelease.filter((b) => {
      const matchTitle = b.book?.title?.toLowerCase().includes(q);
      const matchFn = b.student?.firstName?.toLowerCase().includes(q);
      const matchLn = b.student?.lastName?.toLowerCase().includes(q);
      const matchSn = b.student?.studentNumber?.toLowerCase().includes(q);
      const matchBc = b.copy?.barcode?.toLowerCase().includes(q);
      return matchTitle || matchFn || matchLn || matchSn || matchBc;
    });
  }

  return booksToRelease;
}

/**
 * GET /staff/dashboard
 * Returns the data needed by the LibrarianDashboardPage / CirculationStats components.
 */
export async function getStaffDashboardData(userId) {
  // Verify user is staff
  const user = await User.findByPk(userId, {
    attributes: ["user_id", "role", "status"],
  });
  const access = user ? await getUserAccess(userId) : null;
  if (!user || !hasStaffAccess(access)) {
    const error = new Error("Staff access required.");
    error.status = 403;
    throw error;
  }

  const canReviewCor = access.permissions.includes("COR_REVIEW");

  // 1) Books to release: Approved borrow requests + Offered reservations
  const booksToRelease = await getBooksToReleaseList();

  // 2) Offered reservations with "Ready" status
  const offeredReservations = await Reservation.findAll({
    where: { status: "Ready" },
    include: [
      { model: Book, as: "book", attributes: ["book_id", "title", "cover_image"] },
      {
        model: User,
        as: "student",
        attributes: ["user_id", "first_name", "last_name"],
        include: [{ model: Student, as: "student", attributes: ["user_id", "student_number"] }],
      },
    ],
    order: [["reservation_date", "ASC"]],
  });

  const offeredReservationEntries = offeredReservations.map((r, index) => ({
    id: toId(r.reservation_id),
    bookId: toId(r.book_id),
    bookTitle: r.book?.title ?? "",
    requestedDurationDays: null,
    status: "OFFERED",
    reservedAt: r.reservation_date,
    pickupDeadline: r.expires_at,
    queuePosition: index + 1,
    offeredCopyId: null,
    student: {
      id: toId(r.student?.user_id ?? ""),
      studentNumber: r.student?.student?.student_number ?? "",
      firstName: r.student?.first_name ?? "",
      lastName: r.student?.last_name ?? "",
    },
    offeredCopy: null,
  }));

  // 3) Overdue loans: active borrowed books past due date
  const overdueLoans = await sequelize.query(
    `SELECT
       bb.borrow_id,
       bb.book_id,
       bb.copy_id,
       bb.borrow_date,
       bb.due_date,
       bb.status,
       b.title AS book_title,
       bc.accession_no,
       u.user_id,
       u.first_name,
       u.last_name,
       s.student_number
     FROM borrowed_books bb
     JOIN borrow_requests br ON br.request_id = bb.request_id
     JOIN users u ON u.user_id = br.user_id
     LEFT JOIN students s ON s.user_id = u.user_id
     JOIN books b ON b.book_id = bb.book_id
     LEFT JOIN book_copies bc ON bc.copy_id = bb.copy_id
     WHERE bb.status = 'Borrowed'
       AND bb.due_date < CAST(:today AS date)
     ORDER BY bb.due_date ASC`,
    { replacements: { today: todayInLibraryTz() }, type: QueryTypes.SELECT },
  );

  const formattedOverdueLoans = overdueLoans.map((row) => ({
    id: toId(row.borrow_id),
    bookId: toId(row.book_id),
    bookTitle: row.book_title ?? "",
    copyId: toId(row.copy_id),
    copyBarcode: row.accession_no ?? "",
    status: "ACTIVE",
    borrowedAt: row.borrow_date,
    dueAt: row.due_date,
    returnedAt: null,
    renewedCount: 0,
    student: {
      id: toId(row.user_id),
      studentNumber: row.student_number ?? "",
      firstName: row.first_name ?? "",
      lastName: row.last_name ?? "",
    },
    overdueDays: overdueDays(row.due_date),
  }));

  // Sort by overdue days descending
  formattedOverdueLoans.sort((a, b) => b.overdueDays - a.overdueDays);

  // 4) Counts
  const awaitingRelease = booksToRelease.filter((b) => b.status === "APPROVED" || b.status === "OFFERED").length;
  const pendingCorReviews = canReviewCor
    ? await StudentVerification.count({ where: { status: "Pending" } })
    : null;

  // 5) Pickups due soon: within 1 day
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const pickupsDueSoon = booksToRelease.filter((b) => {
    if (b.status !== "APPROVED" && b.status !== "OFFERED") return false;
    if (!b.pickupDeadline) return false;
    return new Date(b.pickupDeadline) <= tomorrow;
  });

  return {
    booksToRelease,
    awaitingRelease,
    pendingCorReviews,
    overdueLoans: formattedOverdueLoans,
    offeredReservations: offeredReservationEntries,
    pickupsDueSoon,
  };
}

/**
 * GET /staff/dashboard/analytics
 * Read-only circulation analytics for the Librarian dashboard (CIRCULATION permission).
 */
export async function getStaffDashboardAnalytics() {
  const today = todayInLibraryTz();
  const [
    pendingRequests,
    approvedRequests,
    readyReservations,
    activeLoans,
    overdueLoans,
    waitingReservations,
    copiesByStatus,
    activityLast7Days,
    corSummary,
    requestsLast7DaysRows,
    releaseDeadlineRows,
    activeLoansLast7DaysRows,
    topWaitedBooksRows,
  ] = await Promise.all([
    BorrowRequest.count({ where: { status: "Pending" } }),
    BorrowRequest.count({ where: { status: "Approved" } }),
    Reservation.count({ where: { status: "Ready" } }),
    BorrowedBook.count({ where: { status: "Borrowed" } }),
    BorrowedBook.count({
      where: {
        status: "Borrowed",
        due_date: { [Op.lt]: today },
      },
    }),
    Reservation.count({ where: { status: "Waiting" } }),
    getCopiesByStatus(),
    getActivityLast7Days(),
    getCorSummary(),
    // 1) Requests received per day (last 7 days)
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
           SELECT COUNT(*)::int FROM borrow_requests br
           WHERE br.request_date::date = d.day
         ), 0) AS count
       FROM days d
       ORDER BY d.day ASC`,
      { replacements: { today }, type: QueryTypes.SELECT },
    ),
    // 2) Books to release bucketed by pickup deadline (today, 1-2 days, 3+ days)
    sequelize.query(
      `WITH deadlines AS (
         SELECT pickup_deadline::date AS deadline FROM borrow_requests WHERE status = 'Approved'
         UNION ALL
         SELECT expires_at::date AS deadline FROM reservations WHERE status = 'Ready'
       )
       SELECT
         COUNT(*) FILTER (WHERE deadline IS NOT NULL AND deadline <= CAST(:today AS date))::int AS today,
         COUNT(*) FILTER (WHERE deadline > CAST(:today AS date) AND deadline <= CAST(:today AS date) + 2)::int AS soon,
         COUNT(*) FILTER (WHERE deadline IS NULL OR deadline >= CAST(:today AS date) + 3)::int AS later
       FROM deadlines`,
      { replacements: { today }, type: QueryTypes.SELECT },
    ),
    // 3) Active loans snapshot per day (last 7 days)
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
           SELECT COUNT(*)::int
           FROM borrowed_books bb
           WHERE bb.borrow_date IS NOT NULL
             AND bb.borrow_date::date <= d.day
             AND (
               bb.status = 'Borrowed'
               OR (
                 bb.status = 'Returned'
                 AND EXISTS (
                   SELECT 1 FROM returned_books rb
                   WHERE rb.borrow_id = bb.borrow_id
                     AND rb.return_date::date > d.day
                 )
               )
             )
         ), 0) AS count
       FROM days d
       ORDER BY d.day ASC`,
      { replacements: { today }, type: QueryTypes.SELECT },
    ),
    // 4) Top 3 most waited books (Waiting reservations)
    sequelize.query(
      `SELECT
         b.book_id::text AS "bookId",
         b.title,
         COUNT(*)::int AS count
       FROM reservations r
       JOIN books b ON b.book_id = r.book_id
       WHERE r.status = 'Waiting'
       GROUP BY b.book_id, b.title
       ORDER BY count DESC, b.title ASC
       LIMIT 3`,
      { type: QueryTypes.SELECT },
    ),
  ]);

  const booksToRelease = approvedRequests + readyReservations;
  const deadlineRow = releaseDeadlineRows[0] || {};

  return {
    queues: {
      pendingRequests,
      booksToRelease,
      activeLoans,
      overdueLoans,
      waitingReservations,
      pendingCor: corSummary.pending,
    },
    copiesByStatus,
    activityLast7Days,
    corSummary,
    requestsLast7Days: requestsLast7DaysRows.map((row) => ({
      date: String(row.date),
      count: Number(row.count) || 0,
    })),
    releaseByDeadline: {
      today: Number(deadlineRow.today) || 0,
      soon: Number(deadlineRow.soon) || 0,
      later: Number(deadlineRow.later) || 0,
    },
    activeLoansLast7Days: activeLoansLast7DaysRows.map((row) => ({
      date: String(row.date),
      count: Number(row.count) || 0,
    })),
    topWaitedBooks: topWaitedBooksRows.map((row) => ({
      bookId: String(row.bookId),
      title: String(row.title ?? ""),
      count: Number(row.count) || 0,
    })),
  };
}

/**
 * GET /admin/circulation-overview
 * Read-only circulation analytics + release queue + screen counts for /admin/circulation.
 */
export async function getAdminCirculationOverview() {
  const today = todayInLibraryTz();
  const [
    booksToRelease,
    activeLoans,
    overdueLoans,
    corSummary,
    activityLast7Days,
    activityLast30Days,
    releaseDeadlineRows,
    reservationStatusRows,
    requestsByStatusRows,
    screenCountRows,
  ] = await Promise.all([
    getBooksToReleaseList(),
    BorrowedBook.count({ where: { status: "Borrowed" } }),
    BorrowedBook.count({
      where: {
        status: "Borrowed",
        due_date: { [Op.lt]: today },
      },
    }),
    getCorSummary(),
    getActivityLastNDays(7),
    getActivityLastNDays(30),
    sequelize.query(
      `WITH deadlines AS (
         SELECT pickup_deadline::date AS deadline FROM borrow_requests WHERE status = 'Approved'
         UNION ALL
         SELECT expires_at::date AS deadline FROM reservations WHERE status = 'Ready'
       )
       SELECT
         COUNT(*) FILTER (WHERE deadline IS NOT NULL AND deadline <= CAST(:today AS date))::int AS today,
         COUNT(*) FILTER (WHERE deadline > CAST(:today AS date) AND deadline <= CAST(:today AS date) + 2)::int AS soon,
         COUNT(*) FILTER (WHERE deadline IS NULL OR deadline >= CAST(:today AS date) + 3)::int AS later
       FROM deadlines`,
      { replacements: { today }, type: QueryTypes.SELECT },
    ),
    sequelize.query(
      `SELECT status, COUNT(*)::int AS count
       FROM reservations
       GROUP BY status`,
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
         COALESCE(COUNT(*) FILTER (WHERE br.status = 'Pending'), 0)::int AS pending,
         COALESCE(COUNT(*) FILTER (WHERE br.status = 'Approved'), 0)::int AS approved,
         COALESCE(COUNT(*) FILTER (WHERE br.status IN ('Claimed', 'Fulfilled')), 0)::int AS claimed,
         COALESCE(COUNT(*) FILTER (WHERE br.status IN ('Rejected', 'Cancelled', 'Expired')), 0)::int AS closed
       FROM days d
       LEFT JOIN borrow_requests br ON br.request_date::date = d.day
       GROUP BY d.day
       ORDER BY d.day ASC`,
      { replacements: { today }, type: QueryTypes.SELECT },
    ),
    sequelize.query(
      `SELECT
         (SELECT COUNT(*)::int FROM borrow_requests WHERE status IN ('Pending', 'Approved')) AS open_requests,
         (SELECT COUNT(*)::int FROM renewals) AS renewals_count,
         (SELECT COUNT(*)::int FROM penalties WHERE status IN ('Unpaid', 'Partially Paid')) AS unpaid_fines,
         (SELECT COUNT(*)::int FROM book_copies WHERE status IN ('Maintenance', 'Lost', 'Withdrawn')) AS maintenance_copies`,
      { type: QueryTypes.SELECT },
    ),
  ]);

  let readyReservations = 0;
  let waitingReservations = 0;
  let fulfilledReservations = 0;
  let expiredReservations = 0;
  for (const row of reservationStatusRows) {
    const cnt = Number(row.count) || 0;
    if (row.status === "Ready") readyReservations += cnt;
    else if (row.status === "Waiting") waitingReservations += cnt;
    else if (row.status === "Fulfilled") fulfilledReservations += cnt;
    else if (row.status === "Expired" || row.status === "Cancelled") expiredReservations += cnt;
  }

  const awaitingRelease = booksToRelease.filter((b) => b.status === "APPROVED" || b.status === "OFFERED").length;
  const deadlineRow = releaseDeadlineRows[0] || {};
  const countsRow = screenCountRows[0] || {};

  return {
    booksToRelease,
    awaitingRelease,
    releaseByDeadline: {
      today: Number(deadlineRow.today) || 0,
      soon: Number(deadlineRow.soon) || 0,
      later: Number(deadlineRow.later) || 0,
    },
    activeLoans,
    overdueLoans,
    reservationOffers: {
      ready: readyReservations,
      waiting: waitingReservations,
      fulfilled: fulfilledReservations,
      expired: expiredReservations,
    },
    corSummary,
    activityLast7Days,
    activityLast30Days,
    requestsByStatusLast7Days: requestsByStatusRows.map((row) => ({
      date: String(row.date),
      pending: Number(row.pending) || 0,
      approved: Number(row.approved) || 0,
      claimed: Number(row.claimed) || 0,
      closed: Number(row.closed) || 0,
    })),
    screenCounts: {
      booksToRelease: awaitingRelease,
      borrowingRequests: Number(countsRow.open_requests) || 0,
      returnsAndLoans: activeLoans,
      reservationsQueue: readyReservations + waitingReservations,
      renewals: Number(countsRow.renewals_count) || 0,
      unpaidFines: Number(countsRow.unpaid_fines) || 0,
      maintenanceCopies: Number(countsRow.maintenance_copies) || 0,
    },
  };
}
