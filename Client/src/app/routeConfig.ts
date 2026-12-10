import type { SessionUser } from "@/types";
import { can, type Capability } from "@/utils/permissions";

// Route paths and role-based navigation. This is UI access only: hiding a link never protects anything,
// the backend enforces every permission. Admin sees every Librarian screen (can() passes Admin for staff capabilities)
// plus the Admin-only screens, so Admin is a strict superset of Librarian here too.

export const ROUTES = {
  home: "/",
  contact: "/contact",
  terms: "/terms",
  privacy: "/privacy",
  login: "/login",
  signup: "/signup",
  verifyEmail: "/verify-email",
  verificationPending: "/verification-pending",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",

  student: {
    dashboard: "/app/dashboard",
    books: "/app/books",
    bookDetails: (id: string) => `/app/books/${id}`,
    borrowings: "/app/borrowing",
    borrowList: "/app/borrow-list",
    requests: "/app/requests",
    reservations: "/app/reservations",
    renewals: "/app/renewals",
    history: "/app/history",
    cor: "/app/cor",
    penalties: "/app/penalties",
    uploadCor: "/app/cor/upload",
    profile: "/app/profile",
    applyLibrarian: "/app/apply-librarian",
    settings: "/app/settings",
    notifications: "/app/notifications",
  },

  staff: {
    dashboard: "/staff/dashboard",
    booksToRelease: "/staff/books-to-release",
    handover: (requestId: string) => `/staff/handover/${requestId}`,
    requests: "/staff/requests",
    returns: "/staff/returns",
    scan: "/staff/scan",
    reservations: "/staff/reservations",
    renewals: "/staff/renewals",
    fines: "/staff/fines",
    payments: "/staff/payments",
    corReview: "/staff/cor-review",
    books: "/staff/books",
    bookCopies: (bookId: string) => `/staff/books/${bookId}/copies`,
    categories: "/staff/categories",
    authors: "/staff/authors",
    maintenance: "/staff/maintenance",
    shelfLocator: "/staff/shelf-locator",
    settings: "/staff/settings",
    notifications: "/staff/notifications",
  },

  admin: {
    dashboard: "/admin/dashboard",
    createAdmin: "/admin/create-admin",
    users: "/admin/users",
    studentDetails: (studentId: string) => `/admin/users/students/${studentId}`,
    librarians: "/admin/librarians",
    librarianApplications: "/admin/librarian-applications",
    roles: "/admin/roles",
    books: "/admin/books",
    circulation: "/admin/circulation",
    cor: "/admin/cor",
    terms: "/admin/terms",
    settings: "/admin/settings",
    accountSettings: "/admin/account-settings",
    fines: "/admin/fines",
    payments: "/admin/payments",
    reports: "/admin/reports",
    auditLogs: "/admin/audit-logs",
    notifications: "/admin/notifications",
  },
} as const;

export type HeaderSearchConfig =
  | { state: "a"; mode: "live" | "catalog"; placeholder: string }
  | { state: "b"; placeholder: string }
  | { state: "c"; placeholder: string };

const DISABLED_HEADER_SEARCH: HeaderSearchConfig = {
  state: "c",
  placeholder: "Nothing to search on this page",
};

const IN_PAGE_HEADER_SEARCH: HeaderSearchConfig = {
  state: "b",
  placeholder: "Search this page…",
};

/**
 * Single shared header-search configuration across Student, Librarian, and Admin routes.
 * - state "a": real header search (live ?q= filter or catalog redirect)
 * - state "b": focuses the page's own in-page search input (falls back to "c" if none is mounted)
 * - state "c": disabled header search bar (nothing to search on this page)
 */
export const ROUTE_HEADER_SEARCH: Record<string, HeaderSearchConfig> = {
  // Student
  [ROUTES.student.dashboard]: { state: "a", mode: "catalog", placeholder: "Search books…" },
  [ROUTES.student.books]: { state: "a", mode: "live", placeholder: "Search books by title, author or ISBN…" },
  [ROUTES.student.borrowings]: { state: "a", mode: "live", placeholder: "Search my books…" },
  [ROUTES.student.requests]: { state: "a", mode: "live", placeholder: "Search my requests…" },
  [ROUTES.student.reservations]: { state: "a", mode: "live", placeholder: "Search my reservations…" },
  [ROUTES.student.renewals]: { state: "a", mode: "live", placeholder: "Search my renewals…" },
  [ROUTES.student.history]: { state: "a", mode: "live", placeholder: "Search my borrowing history…" },
  [ROUTES.student.borrowList]: DISABLED_HEADER_SEARCH,
  [ROUTES.student.penalties]: DISABLED_HEADER_SEARCH,
  [ROUTES.student.cor]: DISABLED_HEADER_SEARCH,
  [ROUTES.student.uploadCor]: DISABLED_HEADER_SEARCH,
  [ROUTES.student.profile]: DISABLED_HEADER_SEARCH,
  [ROUTES.student.settings]: DISABLED_HEADER_SEARCH,
  [ROUTES.student.notifications]: DISABLED_HEADER_SEARCH,

  // Librarian / Staff (also accessible by Admin)
  [ROUTES.staff.dashboard]: DISABLED_HEADER_SEARCH,
  [ROUTES.staff.requests]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.booksToRelease]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.returns]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.reservations]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.renewals]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.fines]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.payments]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.corReview]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.books]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.categories]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.authors]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.maintenance]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.shelfLocator]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.staff.settings]: DISABLED_HEADER_SEARCH,
  [ROUTES.staff.notifications]: DISABLED_HEADER_SEARCH,

  // Admin
  [ROUTES.admin.dashboard]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.createAdmin]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.users]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.librarians]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.librarianApplications]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.roles]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.books]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.circulation]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.cor]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.terms]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.settings]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.accountSettings]: DISABLED_HEADER_SEARCH,
  [ROUTES.admin.fines]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.payments]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.reports]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.auditLogs]: IN_PAGE_HEADER_SEARCH,
  [ROUTES.admin.notifications]: IN_PAGE_HEADER_SEARCH,
};

export function getHeaderSearchConfig(pathname: string, role?: SessionUser["role"]): HeaderSearchConfig {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (role === "STUDENT" && path.startsWith(`${ROUTES.student.books}/`)) {
    return { state: "a", mode: "catalog", placeholder: "Search books…" };
  }
  return ROUTE_HEADER_SEARCH[path] ?? DISABLED_HEADER_SEARCH;
}

export function homePathFor(user: Pick<SessionUser, "role">): string {
  if (user.role === "ADMIN") return ROUTES.admin.dashboard;
  if (user.role === "LIBRARIAN") return ROUTES.staff.dashboard;
  return ROUTES.student.dashboard;
}

export function notificationsPathFor(user: Pick<SessionUser, "role">): string {
  if (user.role === "STUDENT") return ROUTES.student.notifications;
  return ROUTES.staff.notifications;
}

export function settingsPathFor(user: Pick<SessionUser, "role">): string {
  if (user.role === "ADMIN") return ROUTES.admin.accountSettings;
  if (user.role === "LIBRARIAN") return ROUTES.staff.settings;
  return ROUTES.student.settings;
}

/** Accepts only same-site paths from ?next=, so a crafted link cannot redirect to another site. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  return next;
}

export function postLoginPathFor(user: SessionUser, next: string | null | undefined): string {
  const destination = safeNext(next);
  if (!destination) return homePathFor(user);

  const pathname = destination.split(/[?#]/, 1)[0];
  const capability: Capability | null = pathname === "/app" || pathname.startsWith("/app/")
    ? "STUDENT_AREA"
    : pathname === "/staff" || pathname.startsWith("/staff/")
      ? "STAFF_AREA"
      : pathname === "/admin" || pathname.startsWith("/admin/")
        ? "ADMIN_AREA"
        : null;

  return capability && can(user, capability) ? destination : homePathFor(user);
}


