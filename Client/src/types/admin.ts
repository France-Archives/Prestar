import type { ISODateTime, PageMeta, PageParams, Paginated, UUID } from "./api";
import type { AccountStatus, LibrarianPermission, Permission, SettingValueType, UserRole } from "./enums";
import type { RoleRef } from "./user";

// system_settings -> Setting (derived)
export interface Setting {
  key: string;
  value: string | number | boolean | Record<string, unknown>;
  valueType: SettingValueType;
  description: string;
  updatedAt: ISODateTime | null;
  min?: number | null;
  max?: number | null;
}

/** D8 PATCH /admin/settings/:key */
export interface UpdateSettingRequest {
  value: Setting["value"];
}

/** Existing detailed account row used by mock mode and account-management tools. */
export interface AdminUserRow {
  id: UUID;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerifiedAt: ISODateTime | null;
  displayName: string;
  studentId: UUID | null;
  studentNumber: string | null;
  employeeNumber: string | null;
  createdAt: ISODateTime;
}

/** Exact shape returned by the live GET /admin/users endpoint. */
export interface LiveAdminUserRow {
  id?: UUID;
  email?: string;
  roles?: RoleRef[];
  name: string;
  role: UserRole;
  status: "Active" | "Inactive" | "Suspended";
}

export type AdminUserListRow = AdminUserRow | LiveAdminUserRow;

/** GET /admin/suspensions, GET|POST /admin/users/:id/suspensions. Blocks borrowing, reserving and renewing while ACTIVE. */
export interface Suspension {
  id: UUID;
  userId: UUID;
  reason: string;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD, inclusive; null = until lifted
  status: "ACTIVE" | "LIFTED" | "EXPIRED"; // EXPIRED = ended on its end date
  suspendedBy: UUID;
  liftedBy: UUID | null;
  liftedAt: ISODateTime | null;
  liftRemarks: string | null;
  createdAt: ISODateTime;
}

export interface AdminUserListParams extends PageParams {
  search?: string;
  role?: UserRole;
  accountStatus?: AccountStatus;
}

/** D6 PATCH /admin/users/:userId/status (reason required, history row written). */
export interface UpdateUserStatusRequest {
  status: AccountStatus;
  reason: string;
}

export interface CreateStaffAccountRequest {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  employeeNumber?: string | null;
  permissions?: LibrarianPermission[];
  /** RBAC role codes; empty = the server's default role for the account type. */
  roles?: string[];
}

/** GET /admin/roles row. */
export interface AdminRole {
  id: UUID;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: Permission[];
  userCount: number;
}

export interface PermissionInfo {
  code: Permission;
  description: string;
}

export interface RoleRequest {
  name: string;
  description?: string | null;
  permissions: Permission[];
}

export interface CreatedStaffAccount {
  id: UUID;
  userId: UUID;
  email: string;
  firstName: string;
  lastName: string;
  displayName: string;
  role: "Librarian" | "Admin";
  status: string;
  employeeNumber: string | null;
  emailVerified: boolean;
}

/** Librarian list row (Admin). Librarians are created by an Admin with a password; there are no invitations. */
export interface LibrarianAccount {
  userId: UUID;
  email: string;
  displayName: string;
  employeeNumber: string | null;
  accountStatus: AccountStatus;
  permissions: LibrarianPermission[];
  createdAt: ISODateTime;
}

/** P15 PUT /admin/librarians/:userId/permissions */
export interface UpdateLibrarianPermissionsRequest {
  permissions: LibrarianPermission[];
}

/** D12 GET /admin/audit-logs row. Field list is not in the source. Proposed. TO CONFIRM. */
export interface AuditLog {
  id: UUID;
  actorUserId: UUID;
  actorName: string;
  actorRole: UserRole;
  action: string; // e.g. HANDOVER_CLAIMED, FINE_WAIVED
  rawAction?: string;
  entityType: string;
  entityTable?: string;
  entityId?: UUID | null;
  summary: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  createdAt: ISODateTime;
  auditId?: UUID;
}

/** `meta.searchFrom` (YYYY-MM-DD) is set when a search with no dates was limited to the last 12 months. */
export interface AuditLogPage extends Paginated<AuditLog> {
  meta: PageMeta & { searchFrom?: string };
}

export interface AuditLogParams extends PageParams {
  search?: string;
  actorRole?: UserRole;
  action?: string;
  from?: string; // YYYY-MM-DD
  to?: string;
}