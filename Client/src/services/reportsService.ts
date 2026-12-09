import type {
  AdminCirculationOverviewData,
  AdminDashboardData,
  BorrowingReportRow,
  FinesReportRow,
  OverdueReportRow,
  PopularBook,
  ReportFilters,
  StaffDashboardAnalytics,
  StaffDashboardData,
  StudentDashboardData,
  TopBorrowedBook,
} from "@/types";
import { apiGet } from "@/services/apiClient";
import { ApiError } from "@/utils/errors";
import { LIMITS } from "@/utils/constants";
import { mapRecommendedBook } from "./booksService";

// Student dashboard uses the live endpoint when configured; staff/admin reports remain mock-only.
// The source defines only GET /admin/dashboard and three Admin reports (TC-16). KPI definitions are TO CONFIRM (TC-16).
// The source defines only GET /admin/dashboard and three Admin reports; KPI definitions are TO CONFIRM (TC-16).
// Counts that can be derived from the other mock records are computed live; historical statistics and
// recommendations come from data/mockDashboard.ts.

function normalizedStatus(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
}

function mapDashboardBook(value: unknown): PopularBook["book"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const book = value as Record<string, unknown>;
  const category = book.category && typeof book.category === "object"
    ? book.category as Record<string, unknown>
    : null;
  const authors = Array.isArray(book.authors) ? book.authors : [];
  const availability = book.availability && typeof book.availability === "object"
    ? book.availability as Record<string, unknown>
    : {};
  const availableCopies = Number(availability.availableCopies ?? book.availableCopies ?? 0);
  return {
    id: String(book.id ?? book.bookId),
    title: String(book.title ?? ""),
    isbn: typeof book.isbn === "string" ? book.isbn : null,
    description: typeof book.description === "string" ? book.description : null,
    category: category
      ? { id: String(category.id), name: String(category.name ?? "") }
      : null,
    authors: authors.flatMap((author) => {
      if (!author || typeof author !== "object") return [];
      const row = author as Record<string, unknown>;
      return [{ id: String(row.id), name: String(row.name ?? "") }];
    }),
    availability: {
      availableCopies,
      totalUsableCopies: Number(availability.totalUsableCopies ?? availableCopies),
    },
    coverImageUrl: typeof book.coverImageUrl === "string" ? book.coverImageUrl : null,
  };
}

function mapStudentDashboard(value: StudentDashboardData): StudentDashboardData {
  const response = value as StudentDashboardData & Record<string, unknown>;
  const cor = response.cor as Record<string, unknown>;
  const currentTerm = cor.currentTerm && typeof cor.currentTerm === "object"
    ? cor.currentTerm as Record<string, unknown>
    : null;
  const popularRows = Array.isArray(response.mostBorrowed) ? response.mostBorrowed : [];
  const recommendedRows: unknown = response.recommended;
  if (recommendedRows !== null && !Array.isArray(recommendedRows)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid recommended book list.");
  }
  return {
    ...response,
    accountStatus: normalizedStatus(response.accountStatus) as StudentDashboardData["accountStatus"],
    suspension: response.suspension ?? null,
    emailVerified: Boolean(response.emailVerified),
    cor: {
      status: normalizedStatus(cor.status) as StudentDashboardData["cor"]["status"],
      currentTerm: currentTerm
        ? { id: String(currentTerm.id), name: String(currentTerm.name ?? "") }
        : null,
    },
    commitments: {
      active: Number(response.commitments?.active ?? 0),
      max: Number(response.commitments?.max ?? 0),
      maxCopiesPerBook: response.commitments?.maxCopiesPerBook != null
        ? Number(response.commitments.maxCopiesPerBook)
        : undefined,
    },
    pickupWaiting: (response.pickupWaiting ?? []).map((request) => ({
      id: String(request.id),
      bookId: request.bookId != null ? String(request.bookId) : undefined,
      quantity: request.quantity != null ? Math.max(1, Number(request.quantity) || 1) : 1,
      status: normalizedStatus(request.status),
    })),
    activeLoans: (response.activeLoans ?? []).map((loan) => ({
      id: String(loan.id),
      bookId: loan.bookId != null ? String(loan.bookId) : undefined,
      bookTitle: loan.bookTitle,
      status: "ACTIVE",
      dueAt: loan.dueAt,
    })),
    reservations: (response.reservations ?? []).map((reservation) => ({
      id: String(reservation.id),
      bookId: reservation.bookId != null ? String(reservation.bookId) : undefined,
      status: normalizedStatus(reservation.status) === "READY" ? "OFFERED" : normalizedStatus(reservation.status),
    })),
    recentNotifications: response.recentNotifications ?? null,
    unreadCount: response.unreadCount === null || response.unreadCount === undefined
      ? null
      : Number(response.unreadCount),
    recommended: recommendedRows === null ? null : recommendedRows.map(mapRecommendedBook),
    mostBorrowed: popularRows.map((row) => {
      const item = row as PopularBook & Record<string, unknown>;
      return {
        bookId: String(item.bookId ?? item.id),
        title: item.title,
        loanCount: Number(item.loanCount ?? 0),
        book: mapDashboardBook(item.book),
      };
    }),
  };
}

/** P13 GET /me/dashboard. */
export async function getStudentDashboard(): Promise<StudentDashboardData> {
  return mapStudentDashboard(await apiGet<StudentDashboardData>("/me/dashboard"));
}

/** GET /me/desk-code: a rotating QR code for the student's own books (pickup: request ids, return: loan ids); valid until about 5 minutes after refreshAt. */
export async function getDeskCode(kind: "requests" | "loans", ids: string[]): Promise<{ code: string; refreshAt: string }> {
  return apiGet("/me/desk-code", { [kind]: ids.join(",") });
}

/** P13 GET /staff/dashboard (proposed), composed from H1, P4, P5, V1. Admin sees it too. */
export async function getStaffDashboard(): Promise<StaffDashboardData> {
  return apiGet<StaffDashboardData>("/staff/dashboard");
}

/** GET /staff/dashboard/analytics — read-only circulation analytics for the Librarian dashboard. */
export async function getStaffDashboardAnalytics(): Promise<StaffDashboardAnalytics> {
  return apiGet<StaffDashboardAnalytics>("/staff/dashboard/analytics");
}

/** D1 GET /admin/dashboard */
export async function getAdminDashboard(): Promise<AdminDashboardData> {
  return apiGet<AdminDashboardData>("/admin/dashboard");
}

/** GET /admin/circulation-overview — read-only chart dashboard data for /admin/circulation. */
export async function getAdminCirculationOverview(): Promise<AdminCirculationOverviewData> {
  return apiGet<AdminCirculationOverviewData>("/admin/circulation-overview");
}

/** GET /admin/reports/popular-books: top `limit` titles (1–50) by loans issued between from and to. */
export async function getPopularBooks(filters: ReportFilters & { limit: number }): Promise<TopBorrowedBook[]> {
  if (!Number.isInteger(filters.limit) || filters.limit < 1 || filters.limit > 50) {
    throw new ApiError("UNKNOWN", "The ranking limit must be an integer from 1 to 50.");
  }
  return apiGet<TopBorrowedBook[]>("/admin/reports/popular-books", { ...filters });
}

/** Ranked books from GET /books/top. The server supports limits up to 50, but not offsets or dates. */
export async function getTopBorrowedBooks(limit: number): Promise<TopBorrowedBook[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new ApiError("UNKNOWN", "The ranking limit must be an integer from 1 to 50.");
  }
  return apiGet<TopBorrowedBook[]>("/books/top", { limit });
}

/** D2 GET /admin/reports/borrowing */
export async function getBorrowingReport(filters: ReportFilters = {}): Promise<BorrowingReportRow[]> {
  return apiGet<BorrowingReportRow[]>("/admin/reports/borrowing", { ...filters });
}

/** D3 GET /admin/reports/overdue */
export async function getOverdueReport(filters: ReportFilters = {}): Promise<OverdueReportRow[]> {
  return apiGet<OverdueReportRow[]>("/admin/reports/overdue", { ...filters });
}

/** D4 GET /admin/reports/fines */
export async function getFinesReport(filters: ReportFilters = {}): Promise<FinesReportRow[]> {
  return apiGet<FinesReportRow[]>("/admin/reports/fines", { ...filters });
}

export { LIMITS as _LIMITS };