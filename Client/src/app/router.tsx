import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import { createBrowserRouter, Navigate, Outlet, type RouteObject } from "react-router-dom";
import type { Capability } from "@/utils/permissions";
import { RouteErrorFallback } from "@/components/feedback/AppErrorBoundary";
import { GuestOnly, PageLoading, RequireAuth, RequireCapability, RoleDashboardRedirect } from "./guards";
import { ROUTES } from "./routeConfig";
import RedirectKeepQuery from "@/components/navigation/RedirectKeepQuery";
import LoadingState from "@/components/feedback/LoadingState";

// All application routes. Pages are lazy-loaded and must default-export their component.
// Layouts live in src/layouts (Batch 6); pages in src/features/*/pages (Batch 7).

const page = (loader: () => Promise<{ default: ComponentType }>) => lazy(loader);

// Layouts are lazy too, so each area (public, student, staff, admin) ships in its own chunk
// and the sign-in pages do not download the public site's animation code.
const L = {
  Public: page(() => import("@/layouts/PublicLayout")),
  Student: page(() => import("@/layouts/StudentLayout")),
  Staff: page(() => import("@/layouts/StaffLayout")),
  Admin: page(() => import("@/layouts/AdminLayout")),
};

const P = {
  // public
  Landing: page(() => import("@/features/public-site/pages/LandingPage")),
  Contact: page(() => import("@/features/public-site/pages/ContactPage")),
  Terms: page(() => import("@/features/public-site/pages/TermsPage")),
  Privacy: page(() => import("@/features/public-site/pages/PrivacyPage")),
  NotFound: page(() => import("@/features/public-site/pages/NotFoundPage")),
  // auth
  Login: page(() => import("@/features/auth/pages/LoginPage")),
  ApplyLibrarian: page(() => import("@/features/student/pages/ApplyLibrarianPage")),
  Signup: page(() => import("@/features/auth/pages/SignupPage")),
  VerifyEmail: page(() => import("@/features/auth/pages/VerifyEmailPage")),
  VerificationPending: page(() => import("@/features/auth/pages/VerificationPendingPage")),
  ForgotPassword: page(() => import("@/features/auth/pages/ForgotPasswordPage")),
  ResetPassword: page(() => import("@/features/auth/pages/ResetPasswordPage")),
  // books (shared by every role)
  BookCatalog: page(() => import("@/features/books/pages/BookCatalogPage")),
  BookDetails: page(() => import("@/features/books/pages/BookDetailsPage")),
  // student
  StudentDashboard: page(() => import("@/features/student/pages/StudentDashboardPage")),
  StudentBooksHub: page(() => import("@/features/student/pages/StudentBooksHubPage")),
  MyBorrowings: page(() => import("@/features/student/pages/MyBorrowingsPage")),
  MyBorrowList: page(() => import("@/features/student/pages/MyBorrowListPage")),
  MyRequests: page(() => import("@/features/student/pages/MyRequestsPage")),
  MyReservations: page(() => import("@/features/student/pages/MyReservationsPage")),
  RenewalRequests: page(() => import("@/features/student/pages/RenewalRequestsPage")),
  BorrowingHistory: page(() => import("@/features/student/pages/BorrowingHistoryPage")),
  StudentPenalties: page(() => import("@/features/student/pages/StudentPenaltiesPage")),
  StudentProfile: page(() => import("@/features/student/pages/StudentProfilePage")),
  StudentVerification: page(() => import("@/features/student/pages/StudentVerificationPage")),
  UploadCOR: page(() => import("@/features/student/pages/UploadCORPage")),
  StaffRequestsHub: page(() => import("@/features/librarian/pages/StaffRequestsHubPage")),
  StaffCirculationHub: page(() => import("@/features/librarian/pages/StaffCirculationHubPage")),
  StaffFinesHub: page(() => import("@/features/librarian/pages/StaffFinesHubPage")),
  StaffBooksHub: page(() => import("@/features/librarian/pages/StaffBooksHubPage")),
  LibrarianDashboard: page(() => import("@/features/librarian/pages/LibrarianDashboardPage")),
  ScanCode: page(() => import("@/features/librarian/pages/ScanCodePage")),
  BooksToRelease: page(() => import("@/features/librarian/pages/BooksToReleasePage")),
  HandoverDetails: page(() => import("@/features/librarian/pages/HandoverDetailsPage")),
  BorrowingRequests: page(() => import("@/features/librarian/pages/BorrowingRequestsPage")),
  Returns: page(() => import("@/features/librarian/pages/ReturnsPage")),
  ReservationsQueue: page(() => import("@/features/librarian/pages/ReservationsQueuePage")),
  RenewalManagement: page(() => import("@/features/librarian/pages/RenewalManagementPage")),
  FinesManagement: page(() => import("@/features/librarian/pages/FinesManagementPage")),
  PaymentRecording: page(() => import("@/features/librarian/pages/PaymentRecordingPage")),
  CORReview: page(() => import("@/features/librarian/pages/CORReviewPage")),
  ManageBooks: page(() => import("@/features/librarian/pages/ManageBooksPage")),
  BookCopies: page(() => import("@/features/librarian/pages/BookCopiesPage")),
  ManageCategories: page(() => import("@/features/librarian/pages/ManageCategoriesPage")),
  ManageAuthors: page(() => import("@/features/librarian/pages/ManageAuthorsPage")),
  MaintenanceCopies: page(() => import("@/features/librarian/pages/MaintenanceCopiesPage")),
  ShelfLocator: page(() => import("@/features/librarian/pages/ShelfLocatorPage")),
  // admin
  AdminDashboard: page(() => import("@/features/admin/pages/AdminDashboardPage")),
  CreateAdmin: page(() => import("@/features/admin/pages/CreateAdminPage")),
  UserManagement: page(() => import("@/features/admin/pages/UserManagementPage")),
  StudentDetails: page(() => import("@/features/admin/pages/StudentDetailsPage")),
  LibrarianApplications: page(() => import("@/features/admin/pages/LibrarianApplicationsPage")),
  LibrarianManagement: page(() => import("@/features/admin/pages/LibrarianManagementPage")),
  Roles: page(() => import("@/features/admin/pages/RolesPage")),
  CirculationOverview: page(() => import("@/features/admin/pages/CirculationOverviewPage")),
  AcademicTerms: page(() => import("@/features/admin/pages/AcademicTermsPage")),
  SystemSettings: page(() => import("@/features/admin/pages/SystemSettingsPage")),
  Reports: page(() => import("@/features/admin/pages/ReportsPage")),
  AuditLogs: page(() => import("@/features/admin/pages/AuditLogsPage")),
  NotificationsManagement: page(() => import("@/features/admin/pages/NotificationsManagementPage")),
  // notifications (student and staff share this page)
  Notifications: page(() => import("@/features/notifications/pages/NotificationsPage")),
  // personal account settings (shared by student, librarian, and admin)
  Settings: page(() => import("@/features/settings/pages/SettingsPage")),
};

const el = (Component: LazyExoticComponent<ComponentType>) => (
  <Suspense fallback={<PageLoading />}>
    <Component />
  </Suspense>
);

const layout = (Component: LazyExoticComponent<ComponentType>) => (
  <Suspense fallback={<div className="page"><LoadingState /></div>}>
    <Component />
  </Suspense>
);

/** A route that additionally needs a capability (Admin always passes staff capabilities). */
const gated = (capability: Capability, children: RouteObject[]): RouteObject => ({
  element: <RequireCapability capability={capability} />,
  children,
});

export const studentRoutes: RouteObject[] = [
  { index: true, element: <Navigate to="dashboard" replace /> },
  { path: "dashboard", element: el(P.StudentDashboard) },
  { path: "books", element: el(P.BookCatalog) },
  { path: "books/:bookId", element: el(P.BookDetails) },
  { path: "interests/welcome", element: <Navigate to={ROUTES.student.profile} replace /> },
  { path: "interests", element: <Navigate to={ROUTES.student.profile} replace /> },
  { path: "borrowing", element: el(P.StudentBooksHub) },
  { path: "my-books", element: <RedirectKeepQuery to="/app/borrowing" /> },
  { path: "borrow-list", element: el(P.MyBorrowList) },
  { path: "requests", element: <RedirectKeepQuery to="/app/borrowing?tab=requests" /> },
  { path: "reservations", element: <RedirectKeepQuery to="/app/borrowing?tab=waiting" /> },
  { path: "renewals", element: <RedirectKeepQuery to="/app/borrowing?tab=renewals" /> },
  { path: "history", element: <RedirectKeepQuery to="/app/borrowing?tab=history" /> },
  { path: "penalties", element: el(P.StudentPenalties) },
  { path: "cor", element: el(P.StudentVerification) },
  { path: "cor/upload", element: el(P.UploadCOR) },
  { path: "profile", element: el(P.StudentProfile) },
  { path: "apply-librarian", element: el(P.ApplyLibrarian) },
  { path: "settings", element: el(P.Settings) },
  { path: "notifications", element: el(P.Notifications) },
];

export const staffRoutes: RouteObject[] = [
  { index: true, element: <Navigate to="dashboard" replace /> },
  { path: "dashboard", element: el(P.LibrarianDashboard) },
  { path: "books-to-release", element: <RedirectKeepQuery to="/staff/requests?tab=release" /> },
  gated("CIRCULATION", [
    { path: "handover/:requestId", element: el(P.HandoverDetails) },
    { path: "requests", element: el(P.StaffRequestsHub) },
    { path: "returns", element: el(P.StaffCirculationHub) },
    { path: "scan", element: el(P.ScanCode) },
  ]),
  { path: "reservations", element: <RedirectKeepQuery to="/staff/returns?tab=waiting" /> },
  { path: "renewals", element: <RedirectKeepQuery to="/staff/returns?tab=extensions" /> },
  { path: "penalty-check", element: <RoleDashboardRedirect /> },
  gated("FINE_MANAGE", [{ path: "fines", element: el(P.StaffFinesHub) }]),
  { path: "payments", element: <RedirectKeepQuery to="/staff/fines?tab=payments" /> },
  { path: "settings", element: el(P.Settings) },
  { path: "notifications", element: el(P.Notifications) },
  { path: "books", element: el(P.StaffBooksHub) },
  gated("COR_REVIEW", [{ path: "cor-review", element: el(P.CORReview) }]),
  gated("CATALOG_MANAGE", [
    { path: "books/:bookId/copies", element: el(P.BookCopies) },
    { path: "categories", element: <RedirectKeepQuery to="/staff/books?tab=categories" /> },
    { path: "authors", element: <RedirectKeepQuery to="/staff/books?tab=authors" /> },
    { path: "maintenance", element: <RedirectKeepQuery to="/staff/books?tab=maintenance" /> },
    { path: "archived-books", element: <RedirectKeepQuery to="/staff/books?tab=archived" /> },
  ]),
  { path: "shelf-locator", element: <RedirectKeepQuery to="/staff/books?tab=shelves" /> },
];

export const adminRoutes: RouteObject[] = [
  { index: true, element: <Navigate to="dashboard" replace /> },
  { path: "dashboard", element: el(P.AdminDashboard) },
  gated("USER_MANAGE", [
    { path: "create-admin", element: el(P.CreateAdmin) },
    { path: "users", element: el(P.UserManagement) },
    { path: "users/students/:studentId", element: el(P.StudentDetails) },
  ]),
  { path: "books", element: <Navigate to={ROUTES.staff.books} replace /> },
  gated("REPORTS_VIEW", [{ path: "circulation", element: el(P.CirculationOverview) }]),
  { path: "cor", element: <Navigate to={ROUTES.staff.corReview} replace /> },
  gated("TERM_MANAGE", [{ path: "terms", element: el(P.AcademicTerms) }]),
  gated("SETTINGS_MANAGE", [{ path: "settings", element: el(P.SystemSettings) }]),
  { path: "account-settings", element: el(P.Settings) },
  { path: "policies", element: <Navigate to={ROUTES.admin.dashboard} replace /> },
  { path: "fines", element: <RedirectKeepQuery to="/staff/fines" /> },
  { path: "payments", element: <RedirectKeepQuery to="/staff/fines?tab=payments" /> },
  gated("REPORTS_VIEW", [{ path: "reports", element: el(P.Reports) }]),
  gated("AUDIT_VIEW", [{ path: "audit-logs", element: el(P.AuditLogs) }]),
  gated("NOTIFY_BROADCAST", [{ path: "notifications", element: el(P.NotificationsManagement) }]),
  gated("MANAGE_LIBRARIANS", [{ path: "librarians", element: el(P.LibrarianManagement) }]),
  gated("MANAGE_LIBRARIANS", [{ path: "librarian-applications", element: el(P.LibrarianApplications) }]),
  gated("ROLE_MANAGE", [{ path: "roles", element: el(P.Roles) }]),
];

const PREFETCHERS: Record<string, () => Promise<unknown>> = {
  [ROUTES.student.dashboard]: () => import("@/features/student/pages/StudentDashboardPage"),
  [ROUTES.student.books]: () => import("@/features/books/pages/BookCatalogPage"),
  [ROUTES.student.borrowings]: () => import("@/features/student/pages/StudentBooksHubPage"),
  [ROUTES.student.cor]: () => import("@/features/student/pages/StudentVerificationPage"),
  [ROUTES.student.penalties]: () => import("@/features/student/pages/StudentPenaltiesPage"),
  [ROUTES.student.settings]: () => import("@/features/settings/pages/SettingsPage"),
  [ROUTES.staff.dashboard]: () => import("@/features/librarian/pages/LibrarianDashboardPage"),
  [ROUTES.staff.requests]: () => import("@/features/librarian/pages/StaffRequestsHubPage"),
  [ROUTES.staff.returns]: () => import("@/features/librarian/pages/StaffCirculationHubPage"),
  [ROUTES.staff.fines]: () => import("@/features/librarian/pages/StaffFinesHubPage"),
  [ROUTES.staff.corReview]: () => import("@/features/librarian/pages/CORReviewPage"),
  [ROUTES.staff.books]: () => import("@/features/librarian/pages/StaffBooksHubPage"),
  [ROUTES.staff.settings]: () => import("@/features/settings/pages/SettingsPage"),
  [ROUTES.admin.dashboard]: () => import("@/features/admin/pages/AdminDashboardPage"),
  [ROUTES.admin.circulation]: () => import("@/features/admin/pages/CirculationOverviewPage"),
  [ROUTES.admin.reports]: () => import("@/features/admin/pages/ReportsPage"),
  [ROUTES.admin.auditLogs]: () => import("@/features/admin/pages/AuditLogsPage"),
  [ROUTES.admin.users]: () => import("@/features/admin/pages/UserManagementPage"),
  [ROUTES.admin.accountSettings]: () => import("@/features/settings/pages/SettingsPage"),
};

const prefetchedPaths = new Set<string>();

/** Warm up a lazy route chunk once on sidebar link hover/focus so navigation feels instant. */
export function prefetchRoute(to: string): void {
  const path = to.split(/[?#]/, 1)[0];
  if (prefetchedPaths.has(path)) return;
  const loader = PREFETCHERS[path];
  if (!loader) return;
  prefetchedPaths.add(path);
  void loader().catch(() => {
    prefetchedPaths.delete(path);
  });
}

export const router = createBrowserRouter([
  {
    element: <Outlet />,
    errorElement: <RouteErrorFallback />,
    children: [
  // Public site
  {
    element: layout(L.Public),
    children: [
      { path: ROUTES.home, element: el(P.Landing) },
      { path: ROUTES.contact, element: el(P.Contact) },
      { path: ROUTES.terms, element: el(P.Terms) },
      { path: ROUTES.privacy, element: el(P.Privacy) },
    ],
  },
  // Signed-out only
  {
    element: <GuestOnly />,
    children: [
      { path: ROUTES.login, element: el(P.Login) },
      { path: ROUTES.signup, element: el(P.Signup) },
      { path: ROUTES.forgotPassword, element: el(P.ForgotPassword) },
    ],
  },
  // Token links and post-signup screens: reachable whether or not someone is signed in
  { path: ROUTES.verifyEmail, element: el(P.VerifyEmail) },
  { path: ROUTES.verificationPending, element: el(P.VerificationPending) },
  { path: ROUTES.resetPassword, element: el(P.ResetPassword) },
  // Signed-in areas
  {
    element: <RequireAuth />,
    children: [
      {
        path: "/app",
        element: <RequireCapability capability="STUDENT_AREA" />,
        children: [{ element: layout(L.Student), children: studentRoutes }],
      },
      {
        path: "/staff",
        element: <RequireCapability capability="STAFF_AREA" />,
        children: [{ element: layout(L.Staff), children: staffRoutes }],
      },
      {
        path: "/admin",
        element: <RequireCapability capability="ADMIN_AREA" />,
        children: [{ element: layout(L.Admin), children: adminRoutes }],
      },
    ],
  },
  { path: "*", element: el(P.NotFound) },
    ],
  },
]);