import type {
  AcademicTerm,
  AccountStatus,
  AdminUserListParams,
  AdminUserRow,
  AuditLog,
  AuditLogParams,
  CorSummary,
  CorVerification,
  CreateAcademicTermRequest,
  CreateStaffAccountRequest,
  CreatedStaffAccount,
  FineSummary,
  InviteLibrarianRequest,
  LibrarianAccount,
  Loan,
  NotificationItem,
  NotificationType,
  PageParams,
  Paginated,
  PenaltyCheck,
  Reservation,
  Setting,
  StaffFine,
  StudentProfile,
  UUID,
  UpdateAcademicTermRequest,
  UpdateLibrarianPermissionsRequest,
  UpdateSettingRequest,
  UpdateUserStatusRequest,
} from "@/types";
import { apiClient, apiGet, apiGetPage } from "@/services/apiClient";
import { ApiError, fail, toApiError } from "@/utils/errors";
import {
  validateEmail,
  validateName,
  validatePassword,
  validateRequired,
} from "@/utils/validators";

export type LiveAdminUserRow = Pick<AdminUserRow, "role"> & {
  name: string;
  status: "Active" | "Inactive" | "Suspended";
};

export type AdminUserListRow = AdminUserRow | LiveAdminUserRow;

const check = (message: string | null): void => {
  if (message) fail("VALIDATION_ERROR", message, 422);
};

function validateStaffAccountRequest(req: CreateStaffAccountRequest): void {
  check(validateEmail(req.email));
  check(validateName(req.firstName, "First name"));
  check(validateName(req.lastName, "Last name"));
  check(validatePassword(req.password));
  if (req.employeeNumber && req.employeeNumber.trim().length > 50) {
    fail("VALIDATION_ERROR", "Employee number must not exceed 50 characters.", 400);
  }
}

async function createStaffAccount(
  role: "Librarian" | "Admin",
  req: CreateStaffAccountRequest,
): Promise<CreatedStaffAccount> {
  validateStaffAccountRequest(req);
  try {
    const response = await apiClient.post<{ message: string; user: CreatedStaffAccount }>(
      role === "Librarian" ? "/admin/librarians" : "/admin/admins",
      {
        email: req.email.trim(),
        password: req.password,
        firstName: req.firstName.trim(),
        lastName: req.lastName.trim(),
        employeeNumber: req.employeeNumber?.trim() || null,
      },
    );
    return response.data.user;
  } catch (error) {
    throw toApiError(error);
  }
}

export async function createLibrarian(req: CreateStaffAccountRequest): Promise<CreatedStaffAccount> {
  return createStaffAccount("Librarian", req);
}

export async function createAdmin(req: CreateStaffAccountRequest): Promise<CreatedStaffAccount> {
  return createStaffAccount("Admin", req);
}

// ---------- users ----------

/** D5 GET /admin/users */
export async function listUsers(params: AdminUserListParams = {}): Promise<Paginated<AdminUserListRow>> {
  try {
    const apiRole = params.role ? ({
      STUDENT: "Student",
      LIBRARIAN: "Librarian",
      ADMIN: "Admin",
    } as const)[params.role] : undefined;
    const statusFilters: Partial<Record<AdminUserRow["accountStatus"], string>> = {
      ACTIVE: "Active",
      SUSPENDED: "Suspended",
      DISABLED: "Inactive",
    };
    const apiStatus = params.accountStatus ? statusFilters[params.accountStatus] : undefined;
    const pageSize = params.pageSize ?? 10;
    const serverPageSize = 100;
    const rows: AdminUserListRow[] = [];
    let serverPage = 1;

    while (true) {
      const response = (await apiClient.get<unknown>("/admin/users", {
        params: {
          role: apiRole,
          status: apiStatus,
          page: serverPage,
          limit: serverPageSize,
        },
      })).data;
      if (!response || typeof response !== "object" || Array.isArray(response)) {
        throw new Error("The Server returned an invalid user list.");
      }
      const envelope = response as Record<string, unknown>;
      const pageRows = Array.isArray(envelope.data) ? envelope.data : envelope.users;
      if (!Array.isArray(pageRows)) throw new Error("The Server returned an invalid user list.");
      const mapped = pageRows.map((value): AdminUserListRow => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw new Error("The Server returned an invalid user record.");
        }
        const row = value as Record<string, unknown>;
        if (typeof row.name !== "string" || typeof row.status !== "string" || typeof row.role !== "string") {
          throw new Error("The Server returned an invalid user record.");
        }
        const role = row.role.trim().toUpperCase();
        const status = row.status.trim().toLowerCase();
        if (!["STUDENT", "LIBRARIAN", "ADMIN"].includes(role)
          || !["active", "inactive", "suspended"].includes(status)) {
          throw new Error("The Server returned an unsupported user role or status.");
        }
        return {
          name: row.name,
          role: role as LiveAdminUserRow["role"],
          status: status === "active" ? "Active" : status === "inactive" ? "Inactive" : "Suspended",
        };
      });
      rows.push(...mapped);
      if (mapped.length < serverPageSize) break;
      serverPage += 1;
    }

    const search = params.search?.trim().toLowerCase();
    const filtered = search
      ? rows.filter((row) => "name" in row && row.name.toLowerCase().includes(search))
      : rows;
    const page = params.page ?? 1;
    const start = (page - 1) * pageSize;
    return {
      data: filtered.slice(start, start + pageSize),
      meta: { page, pageSize, total: filtered.length },
    };
  } catch (error) {
    throw toApiError(error);
  }
}

export interface AdminStudentDetails {
  user: AdminUserRow;
  profile: StudentProfile;
  cor: CorSummary;
  verifications: CorVerification[];
  loans: Loan[];
  reservations: Reservation[];
  fines: StaffFine[];
  penaltyCheck: PenaltyCheck;
}

/** Composed view for the student details page (profile + COR + loans + fines + live penalty check). */
export async function getStudentDetails(studentId: UUID): Promise<AdminStudentDetails> {
  try {
    const response = await apiGet<AdminStudentDetails>(`/admin/students/${encodeURIComponent(studentId)}`);
    return response;
  } catch (error) {
    throw toApiError(error);
  }
}

/** D6 PATCH /admin/users/:userId/status. Reason required. Existing loans and due dates are unchanged. */
export async function updateUserStatus(userId: UUID, req: UpdateUserStatusRequest): Promise<AdminUserRow> {
  check(validateRequired(req.reason, "A reason"));
  if (req.status !== "ACTIVE" && req.status !== "SUSPENDED" && req.status !== "DISABLED") {
    fail("VALIDATION_ERROR", "Choose Active, Suspended or Disabled.", 422);
  }
  try {
    const response = (await apiClient.patch<AdminUserRow>(`/admin/users/${encodeURIComponent(userId)}/status`, {
      status: req.status,
      reason: req.reason.trim(),
    })).data;
    return response;
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- librarians ----------

/** Admin list of Librarian accounts. */
export async function listLibrarians(): Promise<LibrarianAccount[]> {
  const result = await listUsers({ role: "LIBRARIAN" });
  return result.data.map((row, idx) => {
    const rawStatus = "status" in row ? row.status : row.accountStatus;
    const accountStatus = (rawStatus ? rawStatus.toUpperCase() : "ACTIVE") as AccountStatus;
    const displayName = "name" in row ? row.name : row.displayName;
    const userId = String("userId" in row && row.userId ? row.userId : "id" in row && row.id ? row.id : idx + 1);
    const email = "email" in row ? row.email : "";
    return {
      userId,
      email,
      accountStatus,
      displayName,
      employeeNumber: null,
      permissions: [],
      invitation: "ACCEPTED" as const,
      createdAt: new Date().toISOString(),
    };
  });
}

/** A9 POST /admin/librarians/invitations. Creates a librarian account directly. */
export async function inviteLibrarian(req: InviteLibrarianRequest): Promise<{ librarian: LibrarianAccount; mockInvitationToken: string }> {
  const account = await createLibrarian({
    email: req.email,
    password: "TempPassword123!",
    firstName: req.firstName,
    lastName: req.lastName,
    employeeNumber: req.employeeNumber,
  });
  return {
    librarian: {
      userId: account.userId,
      email: account.email,
      accountStatus: "ACTIVE",
      displayName: account.displayName,
      employeeNumber: account.employeeNumber,
      permissions: [],
      invitation: "ACCEPTED",
      createdAt: new Date().toISOString(),
    },
    mockInvitationToken: "",
  };
}

/** P15 PUT /admin/librarians/:userId/permissions — BLOCKED: librarians table has no permissions column. */
export async function updateLibrarianPermissions(_userId: UUID, _req: UpdateLibrarianPermissionsRequest): Promise<LibrarianAccount> {
  throw new ApiError("UNSUPPORTED_OPERATION", "Granular librarian permissions are not supported by the database schema.", 501);
}

// ---------- academic terms ----------

function mapLiveAcademicTerm(value: unknown): AcademicTerm {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("The Server returned an invalid academic term.");
  }
  const term = value as Record<string, unknown>;
  if ((typeof term.id !== "string" && typeof term.id !== "number")
    || typeof term.name !== "string" || typeof term.startDate !== "string"
    || typeof term.endDate !== "string" || typeof term.corDeadline !== "string"
    || typeof term.status !== "string") {
    throw new Error("The Server returned an incomplete academic term.");
  }
  const id = String(term.id);
  const isDate = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  };
  if (!/^[1-9]\d*$/.test(id) || !term.name.trim()
    || !isDate(term.startDate) || !isDate(term.endDate) || !isDate(term.corDeadline)
    || term.endDate < term.startDate || term.corDeadline < term.startDate || term.corDeadline > term.endDate) {
    throw new Error("The Server returned invalid academic-term fields.");
  }
  const status = term.status.toUpperCase();
  if (status !== "ACTIVE" && status !== "UPCOMING" && status !== "COMPLETED") {
    throw new Error("The Server returned an unknown academic-term status.");
  }
  return {
    id,
    name: term.name,
    startDate: term.startDate,
    endDate: term.endDate,
    corDeadline: term.corDeadline,
    status,
  };
}

/** GET /academic-terms in live mode. */
export async function listAcademicTerms(): Promise<AcademicTerm[]> {
  try {
    const response = (await apiClient.get<unknown>("/academic-terms")).data;
    if (!Array.isArray(response)) throw new Error("The Server returned an invalid academic-term list.");
    return response.map(mapLiveAcademicTerm);
  } catch (error) {
    throw toApiError(error);
  }
}

export async function getAcademicTerm(id: UUID): Promise<AcademicTerm> {
  const numericId = Number(id);
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(numericId)) {
    fail("VALIDATION_ERROR", "Academic term id must be a positive integer.", 400);
  }
  try {
    const response = (await apiClient.get<unknown>(`/admin/academic-terms/${numericId}`)).data;
    const body = typeof response === "object" && response !== null && "data" in response
      ? (response as { data: unknown }).data
      : response;
    return mapLiveAcademicTerm(body);
  } catch (error) {
    throw toApiError(error);
  }
}

/** D10 POST /admin/academic-terms */
export async function createAcademicTerm(req: CreateAcademicTermRequest): Promise<AcademicTerm> {
  try {
    const response = (await apiClient.post<unknown>("/admin/academic-terms", req)).data;
    const body = typeof response === "object" && response !== null && "data" in response && !("term" in response)
      ? (response as { data: unknown }).data
      : response;
    if (typeof body !== "object" || body === null || !("term" in body)) {
      throw new Error("The Server returned an invalid created academic term.");
    }
    return mapLiveAcademicTerm((body as { term: unknown }).term);
  } catch (error) {
    throw toApiError(error);
  }
}

/** D11 PATCH /admin/academic-terms/:id */
export async function updateAcademicTerm(id: UUID, req: UpdateAcademicTermRequest): Promise<AcademicTerm> {
  const numericId = Number(id);
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(numericId)) {
    fail("VALIDATION_ERROR", "Academic term id must be a positive integer.", 400);
  }
  try {
    const response = (await apiClient.patch<unknown>(`/admin/academic-terms/${numericId}`, req)).data;
    const body = typeof response === "object" && response !== null && "data" in response && !("term" in response)
      ? (response as { data: unknown }).data
      : response;
    if (typeof body !== "object" || body === null || !("term" in body)) {
      throw new Error("The Server returned an invalid updated academic term.");
    }
    return mapLiveAcademicTerm((body as { term: unknown }).term);
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- settings ----------

/** D7 GET /admin/settings: read-only endpoint returning server rules. */
export async function listSettings(): Promise<Setting[]> {
  try {
    const settings = await apiGet<Setting[]>("/admin/settings");
    return settings;
  } catch (error) {
    throw toApiError(error);
  }
}

/** D8 PATCH /admin/settings/:key — BLOCKED: system settings table does not exist. */
export async function updateSetting(_key: string, _req: UpdateSettingRequest): Promise<Setting> {
  throw new ApiError("UNSUPPORTED_OPERATION", "System settings are configured in server rules. Dynamic updates are not supported by the database schema.", 501);
}

// ---------- audit logs ----------

/** GET /admin/audit-logs with server-side filters and pagination. */
export async function listAuditLogs(params: AuditLogParams = {}): Promise<Paginated<AuditLog>> {
  try {
    const response = (await apiClient.get<unknown>("/admin/audit-logs", {
      params: {
        ...(params.from ? { from: params.from } : {}),
        ...(params.to ? { to: params.to } : {}),
        ...(params.actorRole ? { actorRole: params.actorRole } : {}),
        ...(params.action ? { action: params.action } : {}),
        ...(params.search?.trim() ? { search: params.search.trim() } : {}),
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 15,
      },
    })).data;
    if (typeof response !== "object" || response === null || Array.isArray(response)) {
      throw new Error("The Server returned an invalid audit-log list.");
    }
    const body = response as Record<string, unknown>;
    if (!Array.isArray(body.data) || typeof body.meta !== "object" || body.meta === null || Array.isArray(body.meta)) {
      throw new Error("The Server returned an invalid audit-log list.");
    }
    const meta = body.meta as Record<string, unknown>;
    if (typeof meta.page !== "number" || !Number.isSafeInteger(meta.page) || meta.page < 1
      || typeof meta.pageSize !== "number" || !Number.isSafeInteger(meta.pageSize) || meta.pageSize < 1 || meta.pageSize > 100
      || typeof meta.total !== "number" || !Number.isSafeInteger(meta.total) || meta.total < 0) {
      throw new Error("The Server returned invalid audit-log pagination.");
    }
    const data = body.data.map((row: unknown): AuditLog => {
      if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error("The Server returned an invalid audit entry.");
      const item = row as Record<string, unknown>;
      if ((typeof item.id !== "string" && typeof item.id !== "number")
        || (typeof item.auditId !== "string" && typeof item.auditId !== "number")
        || (typeof item.actorUserId !== "string" && typeof item.actorUserId !== "number")
        || typeof item.actorName !== "string" || typeof item.actorRole !== "string"
        || typeof item.action !== "string" || typeof item.entityType !== "string"
        || (item.entityId !== null && typeof item.entityId !== "string" && typeof item.entityId !== "number")
        || typeof item.summary !== "string" || typeof item.createdAt !== "string") {
        throw new Error("The Server returned an incomplete audit entry.");
      }
      if (item.actorRole !== "ADMIN" && item.actorRole !== "LIBRARIAN" && item.actorRole !== "STUDENT") {
        throw new Error("The Server returned an unknown audit actor role.");
      }
      return {
        id: String(item.id),
        auditId: item.auditId === undefined ? undefined : String(item.auditId),
        actorUserId: String(item.actorUserId),
        actorName: item.actorName,
        actorRole: item.actorRole,
        action: item.action,
        entityType: item.entityType,
        entityId: item.entityId === null || item.entityId === undefined ? null : String(item.entityId),
        summary: item.summary,
        createdAt: item.createdAt,
      };
    });
    return {
      data,
      meta: { page: meta.page, pageSize: meta.pageSize, total: meta.total },
    };
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- notifications management ----------

export interface AdminNotificationRow extends NotificationItem {
  recipientName: string;
}

export async function listAllNotifications(params: PageParams & { type?: NotificationType; search?: string } = {}): Promise<Paginated<AdminNotificationRow>> {
  try {
    const response = await apiGetPage<AdminNotificationRow>("/admin/notifications", {
      page: params.page,
      pageSize: params.pageSize,
      type: params.type,
      search: params.search,
    });
    return response;
  } catch (error) {
    throw toApiError(error);
  }
}

export type BroadcastAudience = "ALL_STUDENTS" | "ALL_STAFF" | "EVERYONE";

/** Sends an in-app GENERAL notice via backend broadcast API. */
export async function broadcastNotification(req: { audience: BroadcastAudience; title: string; message: string }): Promise<{ recipients: number }> {
  check(validateRequired(req.title, "Title", 200));
  check(validateRequired(req.message, "Message"));
  try {
    const response = (await apiClient.post<{ message: string; recipients: number }>("/admin/notifications/broadcast", req)).data;
    return { recipients: response.recipients };
  } catch (error) {
    throw toApiError(error);
  }
}

export type { FineSummary };