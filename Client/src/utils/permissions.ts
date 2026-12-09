import type { Permission, SessionUser, UserRole } from "@/types";
import { USER_ROLES } from "@/types";
import { HOME_BY_ROLE } from "@/utils/constants";

export const STAFF_ROLES: readonly UserRole[] = ["LIBRARIAN", "ADMIN"];

export const normalizeUserRole = (role: string | null | undefined): UserRole | null => {
  const normalized = typeof role === "string" ? role.trim().toUpperCase() : "";
  return USER_ROLES.includes(normalized as UserRole) ? (normalized as UserRole) : null;
};

export type Capability =
  | "STUDENT_AREA" // own-data student features (borrow, reserve, renew, upload COR)
  | "STAFF_AREA" // circulation: books to release, check penalties, handover, returns, lost, copies views
  | "ADMIN_AREA" // users, terms, settings, policies, reports, audit logs, notifications management
  | "CATALOG_MANAGE" // books, copies, categories, authors
  | "COR_REVIEW" // approve / reject COR
  | "FINE_MANAGE" // assess fines and record payments
  | "FINE_WAIVE" // Admin only, audited
  | "MANAGE_LIBRARIANS" // create staff accounts and assign roles
  | "SHELF_MANAGE" // move copies between shelves
  | "ROLE_MANAGE" // create roles and edit their permissions
  | "SETTINGS_MANAGE" // edit borrowing limits
  | "CIRCULATION" // requests, handover, loans, returns, renewals, waiting list
  | "USER_MANAGE" // users list, create admin
  | "REPORTS_VIEW" // reports, circulation overview
  | "AUDIT_VIEW" // audit logs
  | "TERM_MANAGE" // academic terms
  | "NOTIFY_BROADCAST"; // notifications management

/** Feature capabilities backed by a database permission (areas are decided by account type). */
const CAPABILITY_PERMISSION: Partial<Record<Capability, Permission>> = {
  CATALOG_MANAGE: "CATALOG_MANAGE",
  COR_REVIEW: "COR_REVIEW",
  FINE_MANAGE: "FINE_PAYMENT",
  FINE_WAIVE: "FINE_WAIVE",
  MANAGE_LIBRARIANS: "USER_MANAGE",
  SHELF_MANAGE: "SHELF_MANAGE",
  ROLE_MANAGE: "ROLE_MANAGE",
  SETTINGS_MANAGE: "SETTINGS_MANAGE",
  REPORTS_VIEW: "REPORTS_VIEW",
  CIRCULATION: "CIRCULATION",
  USER_MANAGE: "USER_MANAGE",
  AUDIT_VIEW: "AUDIT_VIEW",
  TERM_MANAGE: "TERM_MANAGE",
  NOTIFY_BROADCAST: "NOTIFY_BROADCAST",
};

export const isStaffRole = (role: UserRole | null | undefined): boolean => {
  const normalized = normalizeUserRole(role ?? undefined);
  return !!normalized && STAFF_ROLES.includes(normalized);
};
export const isAdminRole = (role: UserRole | null | undefined): boolean => normalizeUserRole(role ?? undefined) === "ADMIN";

export function can(user: SessionUser | null | undefined, capability: Capability): boolean {
  if (!user) return false;
  const role = normalizeUserRole(user.role);
  if (!role) return false;

  // Student view stays student-only even when the account also holds staff permissions.
  if (role === "STUDENT") return capability === "STUDENT_AREA";
  const permission = CAPABILITY_PERMISSION[capability];
  if (permission && user.permissions) return user.permissions.includes(permission);

  if (role === "ADMIN") return capability !== "STUDENT_AREA"; // Admin = Librarian + Admin-only
  if (role !== "LIBRARIAN") return false;

  switch (capability) {
    case "STAFF_AREA":
    case "CIRCULATION":
    case "COR_REVIEW":
    case "CATALOG_MANAGE":
    case "FINE_MANAGE":
    case "SHELF_MANAGE":
      return true;
    case "STUDENT_AREA":
    case "ADMIN_AREA":
    case "FINE_WAIVE":
    case "MANAGE_LIBRARIANS":
      return false;
    default:
      return false;
  }
}

/** For route guards: is the user's role one of the allowed roles? */
export const roleAllowed = (role: UserRole | undefined, allowed: readonly UserRole[]): boolean => {
  const normalized = normalizeUserRole(role ?? undefined);
  return !!normalized && allowed.includes(normalized);
};

export const homeForRole = (role: UserRole): string => HOME_BY_ROLE[role] ?? HOME_BY_ROLE.STUDENT;