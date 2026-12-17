import type { ISODateTime, UUID } from "./api";
import type { AccountStatus, BookCopyStatus } from "./enums";
import type { BookSummary } from "./book";
import type { Loan, StaffLoan } from "./borrowing";
import type { EffectiveCorStatus } from "./verification";
import type { NotificationItem } from "./notification";
import type { AccountSuspension } from "./user";
import type { StaffReservation } from "./reservation";
import type { BookToRelease } from "./staff";

// Student dashboard data is returned by GET /me/dashboard. Staff/admin report APIs remain separate.

export interface PopularBook {
  bookId: UUID;
  title: string;
  loanCount: number;
  book?: BookSummary;
}

export interface TopBorrowedBook {
  id: UUID;
  bookId: UUID;
  title: string;
  loanCount: number;
  coverImageUrl: string | null;
}

export interface StudentDashboardData {
  accountStatus: AccountStatus;
  suspension: AccountSuspension | null;
  emailVerified: boolean;
  cor: { status: EffectiveCorStatus; currentTerm?: { id: UUID; name: string } | null };
  commitments: { active: number; max: number; maxCopiesPerBook?: number };
  pickupWaiting: { id: UUID; bookId?: UUID; quantity?: number; status: string }[];
  activeLoans: (Pick<Loan, "id" | "bookTitle" | "status" | "dueAt"> & { bookId?: UUID })[];
  reservations: { id: UUID; bookId?: UUID; status: string }[];
  recentNotifications: NotificationItem[] | null;
  unreadCount: number | null;
  recommended: BookSummary[] | null;
  mostBorrowed: PopularBook[];
}

export interface StaffDashboardData {
  booksToRelease: BookToRelease[];
  awaitingRelease: number;
  pendingCorReviews: number | null; // null when the viewer lacks COR_REVIEW
  overdueLoans: StaffLoan[];
  offeredReservations: StaffReservation[];
  pickupsDueSoon: BookToRelease[];
}

export interface CorQueueSummary {
  pending: number;
  approved: number;
  rejected: number;
  oldestWaitingDays: number | null;
  submissionsLast7Days: { date: string; count: number }[];
}

export interface StaffDashboardAnalytics {
  queues: {
    pendingRequests: number;
    booksToRelease: number;
    activeLoans: number;
    overdueLoans: number;
    waitingReservations: number;
    pendingCor: number;
  };
  copiesByStatus: Record<BookCopyStatus, number>;
  activityLast7Days: { date: string; loansIssued: number; returns: number }[];
  corSummary: CorQueueSummary;
  requestsLast7Days: { date: string; count: number }[];
  releaseByDeadline: {
    today: number;
    soon: number;
    later: number;
  };
  activeLoansLast7Days: { date: string; count: number }[];
  topWaitedBooks: { bookId: string; title: string; count: number }[];
}

export interface AdminCirculationOverviewData {
  booksToRelease: BookToRelease[];
  awaitingRelease: number;
  releaseByDeadline: {
    today: number;
    soon: number;
    later: number;
  };
  activeLoans: number;
  overdueLoans: number;
  reservationOffers: {
    ready: number;
    waiting: number;
    fulfilled: number;
    expired: number;
  };
  corSummary: CorQueueSummary;
  activityLast7Days: { date: string; loansIssued: number; returns: number }[];
  activityLast30Days: { date: string; loansIssued: number; returns: number }[];
  requestsByStatusLast7Days: {
    date: string;
    pending: number;
    approved: number;
    claimed: number;
    closed: number;
  }[];
  screenCounts: {
    booksToRelease: number;
    borrowingRequests: number;
    returnsAndLoans: number;
    reservationsQueue: number;
    renewals: number;
    unpaidFines: number;
    maintenanceCopies: number;
  };
}

export interface AdminDashboardData {
  totalStudents: number;
  totalLibrarians: number;
  activeLoans: number;
  overdueLoans: number;
  pendingCorReviews: number;
  corSummary?: CorQueueSummary;
  unpaidFineBalance: number;
  copiesByStatus: Record<BookCopyStatus, number>;
  activityLast7Days: { date: string; loansIssued: number; returns: number }[];
  popularBooks: PopularBook[];
}

// ----- Admin reports (D2 to D4). Row shapes are derived. TO CONFIRM. -----
export interface ReportFilters {
  from?: string; // YYYY-MM-DD
  to?: string;
}

export interface BorrowingReportRow {
  loanId: UUID;
  studentName: string;
  studentNumber: string;
  bookTitle: string;
  borrowedAt: ISODateTime;
  dueAt: ISODateTime;
  returnedAt: ISODateTime | null;
  status: string;
}

export interface OverdueReportRow {
  loanId: UUID;
  studentName: string;
  studentNumber: string;
  bookTitle: string;
  dueAt: ISODateTime;
  overdueDays: number;
}

export interface FinesReportRow {
  fineId: UUID;
  studentName: string;
  studentNumber: string;
  fineType: string;
  amount: number;
  paidAmount: number;
  balance: number;
  status: string;
  recordedAt: ISODateTime;
}