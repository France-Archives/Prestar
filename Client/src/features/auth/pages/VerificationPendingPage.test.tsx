// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VerificationPendingPage from "./VerificationPendingPage";
import * as authService from "@/services/authService";

vi.mock("@/services/authService", () => ({
  verifyEmail: vi.fn(),
  resendVerification: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, refresh: vi.fn() }) }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

function renderAt(state?: { email: string }) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/verification-pending", state }]}>
      <Routes>
        <Route path="/verification-pending" element={<VerificationPendingPage />} />
        <Route path="/login" element={<div>Login page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("VerificationPendingPage", () => {
  beforeEach(() => vi.mocked(authService.verifyEmail).mockReset().mockResolvedValue(undefined as never));

  it("sends the user to log in when opened directly, because there is no pending email", () => {
    renderAt();
    expect(screen.getByText("Login page")).toBeTruthy();
    expect(authService.verifyEmail).not.toHaveBeenCalled();
  });

  it("uses the email from signup without asking for it again", async () => {
    const user = userEvent.setup();
    renderAt({ email: "mina@wmsu.edu.ph" });
    expect(screen.queryByLabelText(/School email/)).toBeNull();
    await user.type(screen.getByLabelText("Digit 1 of 6"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(authService.verifyEmail).toHaveBeenCalledWith({ email: "mina@wmsu.edu.ph", code: "123456" });
  });
});
