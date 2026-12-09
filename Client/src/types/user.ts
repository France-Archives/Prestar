import type { ISODateTime, UUID } from "./api";
import type { AccountStatus, LibrarianPermission, Permission, UserRole } from "./enums";

// users -> AuthUser
export interface AuthUser {
  id: UUID;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerifiedAt: ISODateTime | null; // The backend exposes a boolean, not a verification timestamp.
}

// students -> StudentProfile
export interface StudentProfile {
  id: UUID;
  userId: UUID;
  studentNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  suffix: string | null;
  college?: string | null; // optional so existing mock students still compile
  program: string | null; // the student's course
  yearLevel: number | null; // 1-10
  registryStatus: string; // default 'UNKNOWN'
}

// librarians -> LibrarianProfile (derived). permissions storage is TO CONFIRM (TC-08).
export interface LibrarianProfile {
  id: UUID;
  userId: UUID;
  employeeNumber: string | null;
  permissions: LibrarianPermission[];
}

/**
 * What the app holds after GET /auth/me (A8). The exact response shape is not defined in the source,
 * so this is a frontend convenience that merges AuthUser with the matching profile. TO CONFIRM.
 */
export interface SessionUser extends AuthUser {
  emailVerified: boolean;
  /** The student's active suspension, from /auth/me. */
  suspension?: AccountSuspension | null;
  displayName: string;
  avatarUrl?: string | null;
  /** Every account type this login holds (primary first not guaranteed). Defaults to [role]. */
  accountTypes?: UserRole[];
  student: StudentProfile | null;
  librarian: LibrarianProfile | null;
  /** RBAC roles from /auth/me. */
  roles?: RoleRef[];
  /** RBAC permissions from /auth/me (union of roles). Missing = fall back to account-type rules. */
  permissions?: Permission[];
}

export interface RoleRef {
  id?: string;
  code: string;
  name: string;
}

/** An active suspension as /auth/me and /me/dashboard return it. endDate null = until the library lifts it. */
export interface AccountSuspension {
  reason: string;
  startDate: string;
  endDate: string | null;
}

/** Short student reference used by staff tables. */
export interface StudentRef {
  id: UUID;
  studentNumber: string;
  firstName: string;
  lastName: string;
}

/** Reading interest. Source of P1 GET /interests (TO CONFIRM). */
export interface Interest {
  id: UUID;
  name: string;
  categoryId?: number;
  description?: string | null;
}

/** S1 GET /me/profile. Interests are included for convenience. TO CONFIRM. */
export interface StudentProfileDetail extends StudentProfile {
  email: string;
  interests: Interest[];
}

// ----- Request bodies -----

// NO role field. The backend always creates STUDENT.
export interface RegisterStudentRequest {
  email: string;
  password: string;
  studentNumber: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  suffix?: string | null;
  college: string;
  program: string; // the selected course
  yearLevel: number;
  termsAccepted: boolean;
  privacyPolicyAccepted: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

/** A2 response. The session mechanism (cookie vs token) is TO CONFIRM (TC-01). */
export interface LoginResponse {
  user: SessionUser;
}

export interface VerifyEmailRequest {
  email: string;
  code: string;
}
export interface ResendVerificationRequest {
  email: string;
}
export interface ForgotPasswordRequest {
  email: string;
}
export interface VerifyResetCodeRequest {
  email: string;
  otp: string;
}
export interface VerifyResetCodeResult {
  resetToken: string;
  expiresInSeconds: number;
}
export interface ResetPasswordRequest {
  email: string;
  resetToken: string;
  password: string;
  confirmPassword: string;
}
/** S2 PATCH /me/profile. Email change policy is TO CONFIRM (TC-03), so email is not editable. */
export interface UpdateProfileRequest {
  firstName?: string;
  middleName?: string | null;
  lastName?: string;
  suffix?: string | null;
  college?: string | null;
  program?: string | null; // the selected course
  yearLevel?: number | null;
}

/** PUT /me/interests: one or more category IDs, represented as strings in the Client. */
export interface UpdateInterestsRequest {
  interestIds: UUID[];
}