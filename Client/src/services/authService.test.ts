import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/apiClient", () => ({
  apiClient: { post: vi.fn() },
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPut: vi.fn(),
}));

import { apiClient, apiGet, apiPatch, apiPut } from "@/services/apiClient";
import {
  getCurrentUser,
  forgotPassword,
  login,
  register,
  resetPassword,
  resendVerification,
  listInterestOptions,
  getMyInterests,
  updateMyInterests,
  updateMyProfile,
  verifyEmail,
  verifyResetCode,
} from "@/services/authService";

const sessionResponse = {
  id: 42,
  email: "ana.reyes@wmsu.edu.ph",
  role: "Student" as const,
  accountStatus: "ACTIVE",
  emailVerified: true,
  firstName: "Ana",
  lastName: "Reyes",
  displayName: "Ana Reyes",
  student: {
    id: 42,
    userId: 42,
    studentNumber: "2026-00123",
    middleName: "Marie",
    suffix: null,
    college: "College of Computer Studies",
    course: "BS Information Technology",
    program: "BS Information Technology",
    yearLevel: 1,
  },
  librarian: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("live signup and session requests", () => {
  it("requests a password reset code and maps the cooldown", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: {
        message: "If that email is registered, a reset code has been sent.",
        email: sessionResponse.email,
        cooldown_seconds: 120,
      },
    });

    await expect(forgotPassword({ email: sessionResponse.email })).resolves.toEqual({
      message: "If that email is registered, a reset code has been sent.",
      email: sessionResponse.email,
      cooldownSeconds: 120,
    });
    expect(apiClient.post).toHaveBeenCalledWith("/auth/forgot-password", { email: sessionResponse.email });
  });

  it.each([
    [400, "Invalid or expired reset code."],
    [429, "Please wait before requesting another code."],
    [503, "The reset email could not be delivered."],
  ] as const)("preserves forgot-password HTTP %i error message", async (status, message) => {
    vi.mocked(apiClient.post).mockRejectedValue({
      isAxiosError: true,
      message: "Request failed",
      response: { status, data: { message } },
    });

    await expect(forgotPassword({ email: sessionResponse.email })).rejects.toMatchObject({ status, message });
  });

  it("verifies the reset code and returns the short-lived reset token", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { resetToken: "tok_abc123", expiresInSeconds: 600 },
    });

    await expect(verifyResetCode({ email: sessionResponse.email, otp: "847291" })).resolves.toEqual({
      resetToken: "tok_abc123",
      expiresInSeconds: 600,
    });
    expect(apiClient.post).toHaveBeenCalledWith("/auth/verify-reset-code", {
      email: sessionResponse.email,
      otp: "847291",
    });
  });

  it("submits the reset token, password, and confirmation", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Password has been reset successfully." } });
    const request = {
      email: sessionResponse.email,
      resetToken: "tok_abc123",
      password: "NewPassword1",
      confirmPassword: "NewPassword1",
    };

    await expect(resetPassword(request)).resolves.toBeUndefined();
    expect(apiClient.post).toHaveBeenCalledWith("/auth/reset-password", request);
  });

  it.each([
    [400, "Your reset session has expired. Please request a new code."],
    [429, "Too many reset attempts."],
    [503, "The reset email could not be delivered."],
  ] as const)("preserves reset-password HTTP %i error message", async (status, message) => {
    vi.mocked(apiClient.post).mockRejectedValue({
      isAxiosError: true,
      message: "Request failed",
      response: { status, data: { message } },
    });

    await expect(resetPassword({
      email: sessionResponse.email,
      resetToken: "tok_abc123",
      password: "NewPassword1",
      confirmPassword: "NewPassword1",
    })).rejects.toMatchObject({ status, message });
  });

  it("logs in, fetches /me, and maps verified status without inventing a timestamp", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Login successful." } });
    vi.mocked(apiGet).mockResolvedValue(sessionResponse);

    const user = await login({ email: sessionResponse.email, password: "StrongPassword123!" });

    expect(apiClient.post).toHaveBeenCalledWith("/auth/login", {
      email: sessionResponse.email,
      password: "StrongPassword123!",
    });
    expect(apiGet).toHaveBeenCalledWith("/auth/me");
    expect(user.id).toBe("42");
    expect(user.role).toBe("STUDENT");
    expect(user.emailVerified).toBe(true);
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.student?.middleName).toBe("Marie");
  });

  it.each([
    ["Student", "STUDENT"],
    ["Librarian", "LIBRARIAN"],
    ["Admin", "ADMIN"],
  ] as const)("uses /me role %s for the session role", async (backendRole, frontendRole) => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Login successful." } });
    vi.mocked(apiGet).mockResolvedValue({ ...sessionResponse, role: backendRole, student: null });

    await expect(login({ email: sessionResponse.email, password: "StrongPassword123!" }))
      .resolves.toMatchObject({ role: frontendRole });
  });

  it("maps RBAC roles and keeps only known permission codes from /me", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Login successful." } });
    vi.mocked(apiGet).mockResolvedValue({
      ...sessionResponse,
      role: "Librarian",
      student: null,
      roles: [{ id: 2, code: "LIBRARIAN_CIRCULATION", name: "Librarian – Circulation" }],
      permissions: ["CIRCULATION", "COR_REVIEW", "NOT_A_PERMISSION", "CIRCULATION"],
    });

    const user = await login({ email: sessionResponse.email, password: "StrongPassword123!" });
    expect(user.roles).toEqual([{ id: "2", code: "LIBRARIAN_CIRCULATION", name: "Librarian – Circulation" }]);
    expect(user.permissions).toEqual(["CIRCULATION", "COR_REVIEW"]);
  });

  it("maps the backend invalid-credentials response to the login-specific error", async () => {
    vi.mocked(apiClient.post).mockRejectedValue({
      isAxiosError: true,
      message: "Request failed",
      response: { status: 401, data: { error: "Invalid email or password." } },
    });

    await expect(login({ email: sessionResponse.email, password: "wrong" }))
      .rejects.toMatchObject({ code: "INVALID_CREDENTIALS", message: "Invalid email or password." });
    expect(apiGet).not.toHaveBeenCalled();
  });

  it("preserves the unverified email boolean from /me", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Login successful." } });
    vi.mocked(apiGet).mockResolvedValue({ ...sessionResponse, emailVerified: false });

    await expect(login({ email: sessionResponse.email, password: "StrongPassword123!" }))
      .resolves.toMatchObject({ emailVerified: false });
  });

  it("surfaces server errors from /me rather than treating them as a signed-in session", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Login successful." } });
    vi.mocked(apiGet).mockRejectedValue({
      isAxiosError: true,
      message: "Request failed",
      response: { status: 500, data: { error: "Internal server error." } },
    });

    await expect(login({ email: sessionResponse.email, password: "StrongPassword123!" }))
      .rejects.toMatchObject({ code: "INTERNAL_ERROR", message: "Internal server error." });
  });

  it("returns null when /me reports an unauthenticated session", async () => {
    vi.mocked(apiGet).mockRejectedValue({
      isAxiosError: true,
      message: "Request failed",
      response: { status: 401, data: { error: "Authentication required." } },
    });

    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it("posts signup with consent and returns no verification code in live mode", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { message: "OTP sent.", email: sessionResponse.email },
    });
    const request = {
      email: sessionResponse.email,
      password: "StrongPassword123!",
      studentNumber: "2026-00123",
      firstName: "Ana",
      middleName: "Marie",
      lastName: "Reyes",
      suffix: null,
      college: "College of Computer Studies",
      program: "BS Information Technology",
      yearLevel: 1,
      termsAccepted: true,
      privacyPolicyAccepted: true,
    };

    await expect(register(request)).resolves.toEqual({ email: sessionResponse.email });
    expect(apiClient.post).toHaveBeenCalledWith("/auth/signup", request);
  });

  it("maps the frontend verification code to the backend otp field", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "Verified." } });

    await verifyEmail({ email: sessionResponse.email, code: "123456" });

    expect(apiClient.post).toHaveBeenCalledWith("/auth/signup/verify-otp", {
      email: sessionResponse.email,
      otp: "123456",
    });
  });

  it("uses the backend resend route and does not expose a mock code", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "If pending, sent." } });

    await expect(resendVerification({ email: sessionResponse.email })).resolves.toEqual({ cooldownSeconds: undefined });
    expect(apiClient.post).toHaveBeenCalledWith("/auth/signup/resend-otp", {
      email: sessionResponse.email,
    });
  });

  it("updates only the profile fields supported by the Server", async () => {
    vi.mocked(apiPatch).mockResolvedValue(sessionResponse);

    await expect(updateMyProfile({
      firstName: "Ana",
      lastName: "Reyes",
      college: "College of Computer Studies",
      program: "BS Information Technology",
      yearLevel: 2,
    })).resolves.toMatchObject({
      firstName: "Ana",
      yearLevel: 1,
      interests: [],
    });

    expect(apiPatch).toHaveBeenCalledWith("/auth/me", {
      firstName: "Ana",
      lastName: "Reyes",
      college: "College of Computer Studies",
      program: "BS Information Technology",
      yearLevel: 2,
    });
  });

  it("sends middle name and suffix, including null to clear them", async () => {
    vi.mocked(apiPatch).mockResolvedValue(sessionResponse);

    await updateMyProfile({ middleName: "Marie", suffix: null });

    expect(apiPatch).toHaveBeenCalledWith("/auth/me", { middleName: "Marie", suffix: null });
  });
});

describe("live reading interests", () => {
  it("maps interest options and the student's selected interests to string IDs", async () => {
    vi.mocked(apiGet)
      .mockResolvedValueOnce([
        { id: "6", categoryId: 6, name: "History", description: "Past events" },
        { id: "12", categoryId: 12, name: "Science", description: null },
      ])
      .mockResolvedValueOnce([{ id: "6", categoryId: 6, name: "History" }]);

    await expect(listInterestOptions()).resolves.toEqual([
      { id: "6", categoryId: 6, name: "History", description: "Past events" },
      { id: "12", categoryId: 12, name: "Science", description: null },
    ]);
    await expect(getMyInterests()).resolves.toEqual([
      { id: "6", categoryId: 6, name: "History" },
    ]);
    expect(apiGet).toHaveBeenNthCalledWith(1, "/interests");
    expect(apiGet).toHaveBeenNthCalledWith(2, "/me/interests");
  });

  it("sends selected category IDs as numbers and maps the saved response", async () => {
    vi.mocked(apiPut).mockResolvedValue([
      { id: "6", categoryId: 6, name: "History" },
      { id: "12", categoryId: 12, name: "Science" },
    ]);
    await expect(updateMyInterests({ interestIds: ["6", "12"] })).resolves.toEqual([
      { id: "6", categoryId: 6, name: "History" },
      { id: "12", categoryId: 12, name: "Science" },
    ]);
    expect(apiPut).toHaveBeenCalledWith("/me/interests", { interestIds: [6, 12] });
  });

  it("rejects invalid live interest payloads instead of substituting mock values", async () => {
    vi.mocked(apiGet).mockResolvedValue({ interests: [] });
    await expect(listInterestOptions()).rejects.toThrow("The Server returned an invalid interest list.");
    expect(apiGet).toHaveBeenCalledWith("/interests");
  });
});
