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
  acceptInvitation: "/accept-invitation",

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
    notifications: "/app/notifications",
  },

  staff: {
    dashboard: "/staff/dashboard",
    booksToRelease: "/staff/books-to-release",
    handover: (requestId: string) => `/staff/handover/${requestId}`,
    requests: "/staff/requests",
    returns: "/staff/returns",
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
    notifications: "/staff/notifications",
  },

  admin: {
    dashboard: "/admin/dashboard",
    createAdmin: "/admin/create-admin",
    users: "/admin/users",
    studentDetails: (studentId: string) => `/admin/users/students/${studentId}`,
    librarians: "/admin/librarians",
    books: "/admin/books",
    circulation: "/admin/circulation",
    cor: "/admin/cor",
    terms: "/admin/terms",
    settings: "/admin/settings",
    fines: "/admin/fines",
    payments: "/admin/payments",
    reports: "/admin/reports",
    auditLogs: "/admin/audit-logs",
    notifications: "/admin/notifications",
  },
} as const;

export function homePathFor(user: Pick<SessionUser, "role">): string {
  if (user.role === "ADMIN") return ROUTES.admin.dashboard;
  if (user.role === "LIBRARIAN") return ROUTES.staff.dashboard;
  return ROUTES.student.dashboard;
}

export function notificationsPathFor(user: Pick<SessionUser, "role">): string {
  if (user.role === "STUDENT") return ROUTES.student.notifications;
  return ROUTES.staff.notifications;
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

