import type {
  AcademicTerm,
  ApplicationReviewResult,
  ApplicationRoleCode,
  ApplicationStatus,
  LibrarianApplication,
  AdminRole,
  AdminUserListParams,
  AdminUserListRow,
  AdminUserRow,
  LiveAdminUserRow,
  Permission,
  PermissionInfo,
  RoleRef,
  RoleRequest,
  AuditLog,
  AuditLogPage,
  AuditLogParams,
  CorSummary,
  CorVerification,
  CreateAcademicTermRequest,
  CreateStaffAccountRequest,
  CreatedStaffAccount,
  FineSummary,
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
  Suspension,
  UUID,
  UpdateAcademicTermRequest,
  UpdateSettingRequest,
  UpdateUserStatusRequest,
} from "@/types";
import { apiClient, apiGet, apiGetPage, apiPatch, apiPost, apiPut } from "@/services/apiClient";
import { fail, toApiError } from "@/utils/errors";
import {
  validateEmail,
  validateName,
  validatePassword,
  validateRequired,
} from "@/utils/validators";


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
        ...(req.roles?.length ? { roles: req.roles } : {}),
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
          id: row.id == null ? undefined : String(row.id),
          email: typeof row.email === "string" ? row.email : undefined,
          roles: Array.isArray(row.roles) ? (row.roles as RoleRef[]).map((r) => ({ code: r.code, name: r.name })) : [],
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
      ? rows.filter((row) => "name" in row && `${row.name} ${row.email ?? ""}`.toLowerCase().includes(search))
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
    const res = await apiClient.get<AdminStudentDetails | { data?: AdminStudentDetails }>(
      `/admin/students/${encodeURIComponent(studentId)}`,
    );
    const body = res.data;
    if (body && typeof body === "object" && "data" in body && body.data) {
      return body.data;
    }
    return body as AdminStudentDetails;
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
export async function updateSetting(key: string, req: UpdateSettingRequest): Promise<Setting> {
  try {
    return await apiPatch<Setting>(`/admin/settings/${encodeURIComponent(key)}`, { value: req.value });
  } catch (error) {
    throw toApiError(error);
  }
}

// ---- Roles and permissions (RBAC, stored in the database) ----

const wrap = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (error) {
    throw toApiError(error);
  }
};

export const listPermissions = (): Promise<PermissionInfo[]> => wrap(() => apiGet<PermissionInfo[]>("/admin/permissions"));
export const listRoles = (): Promise<AdminRole[]> => wrap(() => apiGet<AdminRole[]>("/admin/roles"));
export const createRole = (req: RoleRequest): Promise<AdminRole> => wrap(() => apiPost<AdminRole>("/admin/roles", req));
export const updateRole = (id: UUID, req: RoleRequest): Promise<AdminRole> =>
  wrap(() => apiPatch<AdminRole>(`/admin/roles/${encodeURIComponent(id)}`, req));
export const deleteRole = (id: UUID): Promise<void> =>
  wrap(async () => { await apiClient.delete(`/admin/roles/${encodeURIComponent(id)}`); });
export const setUserRoles = (userId: UUID, roles: string[]): Promise<{ roles: RoleRef[]; permissions: Permission[] }> =>
  wrap(() => apiPut(`/admin/users/${encodeURIComponent(userId)}/roles`, { roles }));

// ---------- audit logs ----------

/** GET /admin/audit-logs with server-side filters and pagination. */
export async function listAuditLogs(params: AuditLogParams = {}): Promise<AuditLogPage> {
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
        rawAction: typeof item.rawAction === "string" ? item.rawAction : undefined,
        entityType: item.entityType,
        entityTable: typeof item.entityTable === "string" ? item.entityTable : undefined,
        entityId: item.entityId === null || item.entityId === undefined ? null : String(item.entityId),
        summary: item.summary,
        oldValues: item.oldValues && typeof item.oldValues === "object" && !Array.isArray(item.oldValues)
          ? (item.oldValues as Record<string, unknown>)
          : null,
        newValues: item.newValues && typeof item.newValues === "object" && !Array.isArray(item.newValues)
          ? (item.newValues as Record<string, unknown>)
          : null,
        createdAt: item.createdAt,
      };
    });
    return {
      data,
      meta: {
        page: meta.page, pageSize: meta.pageSize, total: meta.total,
        ...(typeof meta.searchFrom === "string" && { searchFrom: meta.searchFrom }),
      },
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

// ---------- suspensions ----------

/** GET /admin/suspensions (every active one), or GET /admin/users/:id/suspensions (one student's history). */
export async function listSuspensions(userId?: UUID): Promise<Suspension[]> {
  try {
    return await apiGet<Suspension[]>(userId ? `/admin/users/${encodeURIComponent(userId)}/suspensions` : "/admin/suspensions");
  } catch (error) {
    throw toApiError(error);
  }
}

/** POST /admin/users/:id/suspensions. Reason required; endDate (YYYY-MM-DD) optional, omitted = until lifted. */
export async function suspendStudent(userId: UUID, req: { reason: string; endDate?: string }): Promise<Suspension> {
  check(validateRequired(req.reason, "A reason"));
  try {
    return await apiPost<Suspension>(`/admin/users/${encodeURIComponent(userId)}/suspensions`, {
      reason: req.reason.trim(),
      ...(req.endDate ? { endDate: req.endDate } : {}),
    });
  } catch (error) {
    throw toApiError(error);
  }
}

/** POST /admin/suspensions/:id/lift */
export async function liftSuspension(suspensionId: UUID): Promise<Suspension> {
  try {
    return await apiPost<Suspension>(`/admin/suspensions/${encodeURIComponent(suspensionId)}/lift`);
  } catch (error) {
    throw toApiError(error);
  }
}

export type { FineSummary };

// ---------- librarian applications (admin) ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nullableString = (v: unknown) => v === null || typeof v === "string";
const bad = (): never => fail("UNKNOWN", "The Server returned an invalid librarian application.", 0);

function parseApplication(v: unknown): LibrarianApplication {
  if (!isObj(v)) return bad();
  const by = v.reviewedBy;
  if (
    typeof v.id !== "string" || typeof v.email !== "string" || typeof v.firstName !== "string"
    || typeof v.lastName !== "string" || !nullableString(v.employeeNumber ?? null)
    || !nullableString(v.studentNumber ?? null) || !nullableString(v.note ?? null)
    || !["Pending", "Approved", "Rejected"].includes(String(v.status))
    || typeof v.submittedAt !== "string" || !nullableString(v.reviewedAt)
    || !nullableString(v.reason) || !nullableString(v.roleCode) || !nullableString(v.userId)
    || !(by === null || (isObj(by) && typeof by.id === "string" && typeof by.name === "string"))
  ) return bad();
  return {
    id: v.id, email: v.email, firstName: v.firstName, lastName: v.lastName,
    studentNumber: (v.studentNumber as string | null) ?? null, note: (v.note as string | null) ?? null,
    employeeNumber: (v.employeeNumber as string | null) ?? null,
    status: v.status as ApplicationStatus, submittedAt: v.submittedAt, reviewedAt: v.reviewedAt as string | null,
    reviewedBy: by === null ? null : { id: (by as { id: string }).id, name: (by as { name: string }).name },
    reason: v.reason as string | null, roleCode: v.roleCode as string | null, userId: v.userId as string | null,
  };
}

/** GET /admin/librarian-applications */
export async function listLibrarianApplications(status: ApplicationStatus | "all", page = 1): Promise<Paginated<LibrarianApplication>> {
  const body = await apiGetPage<unknown>("/admin/librarian-applications", { status, page, pageSize: 20 });
  const meta = isObj(body) ? body.meta : null;
  if (!isObj(body) || !Array.isArray(body.data) || !isObj(meta)
    || typeof meta.page !== "number" || typeof meta.pageSize !== "number" || typeof meta.total !== "number") {
    return bad();
  }
  return { data: body.data.map(parseApplication), meta: { page: meta.page, pageSize: meta.pageSize, total: meta.total } };
}

async function review(id: string, action: "approve" | "reject", body: object): Promise<ApplicationReviewResult> {
  try {
    const res = (await apiClient.post<unknown>(`/admin/librarian-applications/${encodeURIComponent(id)}/${action}`, body)).data;
    if (!isObj(res) || typeof res.emailSent !== "boolean") return bad();
    return { application: parseApplication(res.data), emailSent: res.emailSent };
  } catch (error) {
    throw toApiError(error);
  }
}

/** POST /admin/librarian-applications/:id/approve */
export const approveLibrarianApplication = (id: string, roleCode: ApplicationRoleCode) => review(id, "approve", { roleCode });

/** POST /admin/librarian-applications/:id/reject */
export const rejectLibrarianApplication = (id: string, reason: string) => review(id, "reject", { reason });
