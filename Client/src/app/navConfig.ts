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

/**
 * Staff and Admin navigation sections:
 * UNCHANGED in Phase 1 (same labels, routes, order, and guards).
 */
export const STAFF_SECTIONS: NavSection[] = [
  {
    id: "staff-circulation",
    title: "Circulation",
    items: [
      { label: "Dashboard", to: T.dashboard, capability: "STAFF_AREA" },
      { label: "Books to Release", to: T.booksToRelease, capability: "STAFF_AREA" },
      { label: "Borrowing requests", to: T.requests, capability: "STAFF_AREA" },
      { label: "Returns and loans", to: T.returns, capability: "STAFF_AREA" },
      { label: "Reservations queue", to: T.reservations, capability: "STAFF_AREA" },
      { label: "Renewals", to: T.renewals, capability: "STAFF_AREA" },
    ],
  },
  {
    id: "staff-money",
    title: "Fines and verification",
    items: [
      { label: "Fines", to: T.fines, capability: "STAFF_AREA" },
      { label: "Payments", to: T.payments, capability: "STAFF_AREA" },
      { label: "COR review", to: T.corReview, capability: "COR_REVIEW" },
    ],
  },
  {
    id: "staff-catalog",
    title: "Catalog",
    items: [
      { label: "Books", to: T.books, capability: "STAFF_AREA" },
      { label: "Categories", to: T.categories, capability: "CATALOG_MANAGE" },
      { label: "Shelf locator", to: T.shelfLocator, capability: "CATALOG_MANAGE" },
    ],
  },
  {
    id: "staff-account",
    title: "Account",
    items: [{ label: "Notifications", to: T.notifications, capability: "STAFF_AREA" }],
  },
];

export const ADMIN_SECTIONS: NavSection[] = [
  {
    id: "admin-overview",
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
    ],
  },
  {
    id: "admin-system",
    title: "System",
    items: [
      { label: "Academic terms", to: A.terms, capability: "ADMIN_AREA" },
      { label: "System settings", to: A.settings, capability: "ADMIN_AREA" },
      { label: "Fines", to: A.fines, capability: "ADMIN_AREA" },
      { label: "Payments", to: A.payments, capability: "ADMIN_AREA" },
      { label: "Notifications management", to: A.notifications, capability: "ADMIN_AREA" },
    ],
  },
];

/** Navigation for the signed-in user. Built from shared configuration. */
export function getNavSections(user: SessionUser): NavSection[] {
  const staffSections = user.role === "ADMIN"
    ? STAFF_SECTIONS.map((section) => section.id === "staff-money"
      ? { ...section, title: "Verification", items: section.items.filter((item) => item.to === T.corReview) }
      : section)
    : STAFF_SECTIONS;
  const sections = user.role === "STUDENT"
    ? STUDENT_SECTIONS
    : [...staffSections, ...(user.role === "ADMIN" ? ADMIN_SECTIONS : [])];

  return sections
    .map((s) => ({
      ...s,
      items: s.items
        .map((item) => user.role === "ADMIN" && item.to === T.dashboard
          ? { ...item, to: A.dashboard }
          : item)
        .filter((item) => can(user, item.capability)),
    }))
    .filter((s) => s.items.length > 0);
}
