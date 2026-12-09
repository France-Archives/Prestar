import type { SessionUser, UserRole } from "@/types";
import { can, type Capability } from "@/utils/permissions";
import { ROUTES } from "./routeConfig";

export interface NavItem {
  label: string;
  to: string;
  capability: Capability;
}

export interface NavSection {
  id: string;
  title: string;
  items: NavItem[];
}

export interface NavItemConfig {
  id: string;
  label: string;
  to: string;
  capability: Capability;
  roles?: UserRole[];
  sectionId: string;
  sectionTitle: string;
}

const S = ROUTES.student;
const T = ROUTES.staff;
const A = ROUTES.admin;

/**
 * Student navigation sections (Phase 1):
 * 5 top-level items: Dashboard, Find books, My books, Registration (COR), Fines.
 * Profile is accessible via the user avatar menu; Notifications is in the header bell.
 */
export const STUDENT_SECTIONS: NavSection[] = [
  {
    id: "student-discover",
    title: "Discover",
    items: [
      { label: "Dashboard", to: S.dashboard, capability: "STUDENT_AREA" },
      { label: "Find books", to: S.books, capability: "STUDENT_AREA" },
    ],
  },
  {
    id: "student-library",
    title: "My library",
    items: [
      { label: "My books", to: S.borrowings, capability: "STUDENT_AREA" },
    ],
  },
  {
    id: "student-account",
    title: "Account",
    items: [
      { label: "Registration (COR)", to: S.cor, capability: "STUDENT_AREA" },
      { label: "Fines", to: S.penalties, capability: "STUDENT_AREA" },
    ],
  },
];

export const LIBRARY_WORK_ITEMS: NavItem[] = [
  { label: "Requests", to: T.requests, capability: "STAFF_AREA" },
  { label: "Loans and returns", to: T.returns, capability: "STAFF_AREA" },
  { label: "Fines and payments", to: T.fines, capability: "STAFF_AREA" },
  { label: "Registration review", to: T.corReview, capability: "COR_REVIEW" },
  { label: "Books", to: T.books, capability: "STAFF_AREA" },
];

/**
 * Staff navigation sections:
 * Exactly 6 items: Dashboard, Requests, Loans and returns, Fines and payments, Registration review, Books.
 * Notifications is accessible via the header bell icon.
 */
export const STAFF_SECTIONS: NavSection[] = [
  {
    id: "staff-overview",
    title: "Overview",
    items: [
      { label: "Dashboard", to: T.dashboard, capability: "STAFF_AREA" },
    ],
  },
  {
    id: "staff-work",
    title: "Library work",
    items: LIBRARY_WORK_ITEMS,
  },
];

/**
 * Admin navigation sections:
 * Dashboard, Library work (shared with staff), Administration, People, and System.
 * Duplicate Fines and Payments removed from System; Notifications in header bell.
 */
export const ADMIN_SECTIONS: NavSection[] = [
  {
    id: "admin-overview",
    title: "Overview",
    items: [
      { label: "Dashboard", to: A.dashboard, capability: "ADMIN_AREA" },
    ],
  },
  {
    id: "admin-work",
    title: "Library work",
    items: LIBRARY_WORK_ITEMS,
  },
  {
    id: "admin-overview-admin",
    title: "Administration",
    items: [
      { label: "Circulation overview", to: A.circulation, capability: "ADMIN_AREA" },
      { label: "Reports", to: A.reports, capability: "ADMIN_AREA" },
      { label: "Audit logs", to: A.auditLogs, capability: "ADMIN_AREA" },
    ],
  },
  {
    id: "admin-people",
    title: "People",
    items: [
      { label: "Users", to: A.users, capability: "ADMIN_AREA" },
      { label: "Create admin", to: A.createAdmin, capability: "ADMIN_AREA" },
      { label: "Librarians", to: A.librarians, capability: "MANAGE_LIBRARIANS" },
      { label: "Librarian applications", to: A.librarianApplications, capability: "MANAGE_LIBRARIANS" },
      { label: "Roles", to: A.roles, capability: "ROLE_MANAGE" },
    ],
  },
  {
    id: "admin-system",
    title: "System",
    items: [
      { label: "Academic terms", to: A.terms, capability: "ADMIN_AREA" },
      { label: "System settings", to: A.settings, capability: "ADMIN_AREA" },
      { label: "Notifications management", to: A.notifications, capability: "ADMIN_AREA" },
    ],
  },
];

/** Navigation for the signed-in user. Built from shared configuration. */
export function getNavSections(user: SessionUser): NavSection[] {
  const sections = user.role === "STUDENT"
    ? STUDENT_SECTIONS
    : user.role === "ADMIN"
      ? ADMIN_SECTIONS
      : STAFF_SECTIONS;

  return sections
    .map((s) => ({
      ...s,
      items: s.items.filter((item) => can(user, item.capability)),
    }))
    .filter((s) => s.items.length > 0);
}
