import type {
  AccountStatus,
  ForgotPasswordRequest,
  Interest,
  LoginRequest,
  MyLibrarianApplication,
  RegisterStudentRequest,
  ResendVerificationRequest,
  ResetPasswordRequest,
  SessionUser,
  StudentProfileDetail,
  UserRole,
  UpdateInterestsRequest,
  UpdateProfileRequest,
  VerifyEmailRequest,
  VerifyResetCodeRequest,
  VerifyResetCodeResult,
} from "@/types";
import { isPermission } from "@/types";
import { apiClient, apiGet, apiPatch, apiPost, apiPut } from "@/services/apiClient";
import { ApiError, fail, toApiError } from "@/utils/errors";

export interface ForgotPasswordResult {
  message?: string;
  email?: string;
  cooldownSeconds?: number;
}

interface BackendSignupResponse {
  message: string;
  email: string;
  cooldownSeconds?: number;
  cooldown_seconds?: number;
}

interface BackendMessageResponse {
  message: string;
  cooldownSeconds?: number;
  cooldown_seconds?: number;
}

interface BackendSessionUser {
  id: number | string;
  email: string;
  role: string;
  accountStatus: string;
  suspension?: { reason: string; startDate: string; endDate: string | null } | null;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  displayName: string;
  avatarUrl?: string | null;
  student: {
    id: number | string;
    userId: number | string;
    studentNumber: string;
    middleName: string | null;
    suffix: string | null;
    college: string | null;
    course: string | null;
    program: string | null;
    yearLevel: number | null;
  } | null;
  librarian: unknown;
  accountTypes?: string[];
  roles?: { id: number | string; code: string; name: string }[];
  permissions?: string[];
}

function isAccountStatus(status: string): status is AccountStatus {
  return ["ACTIVE", "SUSPENDED", "PENDING_VERIFICATION", "DISABLED"].some((value) => value === status);
}

const TYPE_BY_API: Record<string, UserRole> = { STUDENT: "STUDENT", LIBRARIAN: "LIBRARIAN", ADMIN: "ADMIN" };
/** Every account type the login holds; falls back to the primary role when the server sends none. */
function accountTypes(types: string[] | undefined, role: UserRole): UserRole[] {
  const list = [...new Set((types ?? []).map((t) => TYPE_BY_API[String(t).toUpperCase()]).filter(Boolean))];
  return list.length ? list : [role];
}

function mapBackendSessionUser(user: BackendSessionUser): SessionUser {
  const roleByBackendRole: Record<string, UserRole> = {
    Student: "STUDENT",
    Librarian: "LIBRARIAN",
    Admin: "ADMIN",
  };
  const role = roleByBackendRole[user.role];
  if (!role) {
    throw new Error(`Unsupported backend user role: ${user.role}`);
  }
  if (!isAccountStatus(user.accountStatus)) {
    throw new Error(`Unsupported backend account status: ${user.accountStatus}`);
  }
  const accountStatus = user.accountStatus;
  return {
    id: String(user.id),
    email: user.email,
    role,
    accountStatus,
    suspension: user.suspension ?? null,
    emailVerified: user.emailVerified,
    // /auth/me provides a boolean, not the email verification timestamp.
    emailVerifiedAt: null,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl ?? null,
    student: user.student
      ? {
          id: String(user.student.id),
          userId: String(user.student.userId),
          studentNumber: user.student.studentNumber,
          firstName: user.firstName,
          middleName: user.student.middleName,
          lastName: user.lastName,
          suffix: user.student.suffix,
          college: user.student.college,
          program: user.student.program ?? user.student.course,
          yearLevel: user.student.yearLevel,
          registryStatus: "UNKNOWN",
        }
      : null,
    librarian: null,
    accountTypes: accountTypes(user.accountTypes, role),
    roles: (user.roles ?? []).map((r) => ({ id: String(r.id), code: r.code, name: r.name })),
    permissions: [...new Set((user.permissions ?? []).filter(isPermission))],
  };
}

/** A2 POST /auth/login. TC-02 baseline: PENDING_VERIFICATION students may log in (limited); borrowing stays blocked. */
export async function login(req: LoginRequest): Promise<SessionUser> {
  try {
    await apiClient.post<BackendMessageResponse>("/auth/login", req);
  } catch (error) {
    const apiError = toApiError(error);
    if (apiError.status === 401) {
      throw new ApiError("INVALID_CREDENTIALS", apiError.message, apiError.status, apiError.details, apiError.requestId);
    }
    throw apiError;
  }
  let backendUser: BackendSessionUser;
  try {
    backendUser = await apiGet<BackendSessionUser>("/auth/me");
  } catch (error) {
    throw toApiError(error);
  }
  return mapBackendSessionUser(backendUser);
}

/** A3 POST /auth/logout */
export async function logout(): Promise<void> {
  await apiPost<void>("/auth/logout");
}

/** A8 GET /auth/me. Returns null (instead of a 401) when nobody is signed in, for the app start-up check. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    return mapBackendSessionUser(await apiGet<BackendSessionUser>("/auth/me"));
  } catch (error) {
    const apiError = toApiError(error);
    if (apiError.status === 401) return null;
    throw apiError;
  }
}

/** A1 POST /auth/register. The role is never read from the request: public signup always creates a STUDENT. */
export async function register(req: RegisterStudentRequest): Promise<{ email: string; cooldownSeconds?: number }> {
  const response = await apiClient.post<BackendSignupResponse>("/auth/signup", req);
  const cooldownSeconds = response.data.cooldownSeconds ?? response.data.cooldown_seconds;
  return { email: response.data.email, cooldownSeconds };
}

/** A4 POST /auth/verify-email. Single-use, expiring one-time code. */
export async function verifyEmail(req: VerifyEmailRequest): Promise<void> {
  await apiClient.post<BackendMessageResponse>("/auth/signup/verify-otp", {
    email: req.email,
    otp: req.code,
  });
}

/** A5 POST /auth/resend-verification. The response is always generic (no account enumeration). */
export async function resendVerification(req: ResendVerificationRequest): Promise<{ cooldownSeconds?: number }> {
  const response = await apiClient.post<BackendMessageResponse>("/auth/signup/resend-otp", req);
  const cooldownSeconds = response.data.cooldownSeconds ?? response.data.cooldown_seconds;
  return { cooldownSeconds };
}

/** A6 POST /auth/forgot-password. The live response is generic for every email. */
export async function forgotPassword(req: ForgotPasswordRequest): Promise<ForgotPasswordResult> {
  try {
    const response = await apiClient.post<{
      message: string;
      email: string;
      cooldown_seconds: number;
    }>("/auth/forgot-password", req);
    return {
      message: response.data.message,
      email: response.data.email,
      cooldownSeconds: response.data.cooldown_seconds,
    };
  } catch (error) {
    throw toApiError(error);
  }
}

/** A6b POST /auth/verify-reset-code */
export async function verifyResetCode(req: VerifyResetCodeRequest): Promise<VerifyResetCodeResult> {
  try {
    const response = await apiClient.post<VerifyResetCodeResult>("/auth/verify-reset-code", req);
    return response.data;
  } catch (error) {
    throw toApiError(error);
  }
}

/** A7 POST /auth/reset-password */
export async function resetPassword(req: ResetPasswordRequest): Promise<void> {
  try {
    await apiClient.post<BackendMessageResponse>("/auth/reset-password", req);
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- student profile and interests ----------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mapBackendInterest(value: unknown): Interest {
  if (!isRecord(value)) throw new ApiError("UNKNOWN", "The Server returned an invalid interest.");
  const id = value.id;
  const categoryId = Number(value.categoryId);
  if ((typeof id !== "string" && typeof id !== "number")
    || !/^[1-9]\d*$/.test(String(id))
    || !Number.isSafeInteger(categoryId) || categoryId <= 0
    || String(id) !== String(categoryId)
    || typeof value.name !== "string" || !value.name.trim()) {
    throw new ApiError("UNKNOWN", "The Server returned an interest without a valid category ID or name.");
  }
  return {
    id: String(id),
    categoryId,
    name: value.name,
    ...(value.description === null || typeof value.description === "string"
      ? { description: value.description }
      : {}),
  };
}

function mapBackendInterestList(value: unknown): Interest[] {
  if (!Array.isArray(value)) throw new ApiError("UNKNOWN", "The Server returned an invalid interest list.");
  return value.map(mapBackendInterest);
}

/** GET /api/interests. */
export async function listInterestOptions(): Promise<Interest[]> {
  return mapBackendInterestList(await apiGet<unknown>("/interests"));
}

/** Alias used by context. */
export { listInterestOptions as listInterests };

/** GET /api/me/interests. */
export async function getMyInterests(): Promise<Interest[]> {
  return mapBackendInterestList(await apiGet<unknown>("/me/interests"));
}

/** S1 GET /me/profile */
export async function getMyProfile(): Promise<StudentProfileDetail> {
  const user = mapBackendSessionUser(await apiGet<BackendSessionUser>("/auth/me"));
  if (!user.student) fail("FORBIDDEN", "A student profile is required.", 403);
  return { ...user.student, email: user.email, interests: [] };
}

/** S2 PATCH /me/profile. Email is not editable (TC-03). */
export async function updateMyProfile(req: UpdateProfileRequest): Promise<StudentProfileDetail> {
  const updated = await apiPatch<BackendSessionUser>("/auth/me", {
    ...(req.firstName === undefined ? {} : { firstName: req.firstName }),
    ...(req.middleName === undefined ? {} : { middleName: req.middleName }),
    ...(req.lastName === undefined ? {} : { lastName: req.lastName }),
    ...(req.suffix === undefined ? {} : { suffix: req.suffix }),
    ...(req.college === undefined ? {} : { college: req.college }),
    ...(req.program === undefined ? {} : { program: req.program }),
    ...(req.yearLevel === undefined ? {} : { yearLevel: req.yearLevel }),
  });
  const user = mapBackendSessionUser(updated);
  if (!user.student) fail("FORBIDDEN", "A student profile is required.", 403);
  return { ...user.student, email: user.email, interests: [] };
}

/** PUT /api/me/interests. */
export async function updateMyInterests(req: UpdateInterestsRequest): Promise<Interest[]> {
  const interestIds = req.interestIds.map((id) => Number(id));
  if (!interestIds.every((id) => Number.isSafeInteger(id) && id > 0)) {
    fail("VALIDATION_ERROR", "Selected interests must have valid category IDs.", 400);
  }
  return mapBackendInterestList(await apiPut<unknown>("/me/interests", { interestIds }));
}

/** POST /auth/me/avatar — multipart field "avatar" (max 2 MB, JPEG/PNG/WebP). */
export async function uploadMyAvatar(blob: Blob): Promise<string> {
  const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
  const form = new FormData();
  form.append("avatar", blob, `avatar.${ext}`);
  try {
    const response = await apiClient.post<{ data?: { avatarUrl?: string }; avatarUrl?: string }>(
      "/auth/me/avatar",
      form,
      { headers: { "Content-Type": "multipart/form-data" } },
    );
    const avatarUrl = response.data?.data?.avatarUrl ?? response.data?.avatarUrl;
    if (!avatarUrl) {
      throw new ApiError("UNKNOWN", "The server did not return an avatar URL.");
    }
    return avatarUrl;
  } catch (error) {
    throw toApiError(error);
  }
}

/** DELETE /auth/me/avatar — removes the current user's profile photo. */
export async function deleteMyAvatar(): Promise<void> {
  try {
    await apiClient.delete("/auth/me/avatar");
  } catch (error) {
    throw toApiError(error);
  }
}

// ---------- my librarian application ----------

function parseMine(v: unknown): MyLibrarianApplication | null {
  if (v === null || v === undefined) return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown) => x === null || x === undefined || typeof x === "string";
  if (typeof v !== "object" || (typeof o.id !== "string" && typeof o.id !== "number")
    || !["Pending", "Approved", "Rejected"].includes(String(o.status)) || typeof o.submittedAt !== "string"
    || !str(o.note) || !str(o.reviewReason) || !str(o.approvedRoleCode)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid response.");
  }
  return {
    id: String(o.id), status: o.status as MyLibrarianApplication["status"], note: (o.note as string) ?? null,
    submittedAt: o.submittedAt, reviewReason: (o.reviewReason as string) ?? null, approvedRoleCode: (o.approvedRoleCode as string) ?? null,
  };
}

/** GET /me/librarian-application: the latest one, or null. */
export async function getMyLibrarianApplication(): Promise<MyLibrarianApplication | null> {
  try {
    return parseMine((await apiClient.get<{ data: unknown }>("/me/librarian-application")).data?.data);
  } catch (error) {
    throw toApiError(error);
  }
}

/** POST /me/librarian-application */
export async function applyForLibrarian(note?: string): Promise<MyLibrarianApplication> {
  try {
    const app = parseMine((await apiClient.post<{ data: unknown }>("/me/librarian-application", note ? { note } : {})).data?.data);
    if (!app) throw new ApiError("UNKNOWN", "The Server returned an invalid response.");
    return app;
  } catch (error) {
    throw toApiError(error);
  }
}
