import { Op } from "sequelize";
import {
  Book,
  BorrowedBook,
  BorrowRequest,
  Reservation,
  StudentVerification,
  User,
} from "../models/index.js";
import { MAX_ACTIVE_BORROWS, MAX_COPIES_PER_BOOK } from "../config/libraryRules.js";
import { getTopBorrowedBooks } from "./bookService.js";
import { getRecommendedBooksForUser } from "./interestService.js";
import { getActiveTerm } from "./academicTermService.js";
import { countHeldItems, findActiveSuspension } from "./borrowEligibilityService.js";
import { accountStatusCode, canSignIn } from "../utils/accountStatus.js";
import { todayInLibraryTz } from "../utils/libraryDate.js";

const toId = (value) => String(value);

export function effectiveCorStatus(verification, today) {
  if (!verification) return "MISSING";
  if (verification.status === "Pending") return "PENDING";
  if (verification.status === "Rejected") return "REJECTED";
  if (verification.status === "Expired") return "EXPIRED";
  if (verification.status === "Approved") {
    if (verification.valid_from && today < verification.valid_from) return "NOT_YET_EFFECTIVE";
    if (verification.valid_until && today > verification.valid_until) return "EXPIRED";
    return "APPROVED";
  }
  return "MISSING";
}

function formatPopularBook(book) {
  return {
    id: toId(book.bookId),
    bookId: toId(book.bookId),
    title: book.title,
    loanCount: book.loanCount,
    book: {
      id: toId(book.bookId),
      isbn: book.isbn ?? null,
      title: book.title,
      description: book.description ?? null,
      category: book.category
        ? { id: toId(book.category.id), name: book.category.name }
        : null,
      authors: (book.authors ?? []).map((author) => ({
        id: toId(author.id),
        name: author.name,
      })),
      availability: {
        availableCopies: book.availability.availableCopies,
        totalUsableCopies: book.availability.totalUsableCopies,
      },
      coverImageUrl: book.coverImageUrl ?? null,
    },
  };
}

export async function getStudentDashboardData(userId) {
  const user = await User.findByPk(userId, {
    attributes: ["user_id", "role", "status", "email_verified"],
  });
  if (!user || user.role !== "Student" || !canSignIn(user)) {
    const error = new Error("Student account is not active.");
    error.status = 401;
    throw error;
  }

  const activeTerm = await getActiveTerm({
    attributes: ["term_id", "term_name", "start_date", "end_date", "cor_deadline", "status"],
  });
  const verification = activeTerm
    ? await StudentVerification.findOne({
        where: { user_id: userId, term_id: activeTerm.term_id },
        attributes: ["verification_id", "status", "valid_from", "valid_until"],
      })
    : null;
  const today = todayInLibraryTz();

  const [
    pickupRequests,
    loans,
    reservations,
    heldItems,
    popularBooks,
    recommendedBooks,
    suspension,
  ] = await Promise.all([
      BorrowRequest.findAll({
        where: {
          user_id: userId,
          status: "Approved",
        },
        include: [{ model: Book, as: "book", attributes: ["book_id", "title"] }],
        order: [["request_date", "ASC"]],
      }),
      BorrowedBook.findAll({
        where: { status: "Borrowed" },
        include: [
          {
            model: BorrowRequest,
            as: "request",
            where: { user_id: userId },
            attributes: [],
            required: true,
          },
          { model: Book, as: "book", attributes: ["book_id", "title"] },
        ],
        order: [["borrow_id", "DESC"]],
      }),
      Reservation.findAll({
        where: {
          user_id: userId,
          status: { [Op.in]: ["Waiting", "Ready"] },
        },
        include: [{ model: Book, as: "book", attributes: ["book_id", "title"] }],
        order: [["reservation_date", "DESC"]],
      }),
      countHeldItems(userId),
      getTopBorrowedBooks(5, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)),
      getRecommendedBooksForUser(userId, 8),
      findActiveSuspension(userId),
    ]);

  const currentTerm = activeTerm
    ? {
        id: toId(activeTerm.term_id),
        name: activeTerm.term_name,
        startDate: activeTerm.start_date,
        endDate: activeTerm.end_date,
        corDeadline: activeTerm.cor_deadline,
        status: String(activeTerm.status).toUpperCase(),
      }
    : null;

  return {
    accountStatus: accountStatusCode(user.status),
    suspension: suspension
      ? { reason: suspension.reason_details, startDate: suspension.start_date, endDate: suspension.end_date }
      : null,
    emailVerified: user.email_verified === true,
    cor: {
      status: effectiveCorStatus(verification, today),
      currentTerm,
    },
    commitments: {
      active: heldItems.total,
      max: MAX_ACTIVE_BORROWS,
      maxCopiesPerBook: MAX_COPIES_PER_BOOK,
    },
    pickupWaiting: pickupRequests.map((request) => ({
      id: toId(request.request_id),
      bookId: toId(request.book_id),
      quantity: Number(request.quantity ?? 1),
      status: "APPROVED",
    })),
    activeLoans: loans.map((loan) => ({
      id: toId(loan.borrow_id),
      bookId: toId(loan.book_id),
      bookTitle: loan.book?.title ?? "",
      status: "ACTIVE",
      dueAt: loan.due_date,
    })),
    reservations: reservations.map((reservation) => ({
      id: toId(reservation.reservation_id),
      bookId: toId(reservation.book_id),
      status: reservation.status === "Ready" ? "OFFERED" : "WAITING",
    })),
    recentNotifications: null,
    unreadCount: null,
    recommended: recommendedBooks.length > 0 ? recommendedBooks : null,
    mostBorrowed: popularBooks.map(formatPopularBook),
  };
}
