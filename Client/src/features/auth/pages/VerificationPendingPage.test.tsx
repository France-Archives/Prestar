// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VerificationPendingPage from "./VerificationPendingPage";
import * as authService from "@/services/authService";

vi.mock("@/services/authService", () => ({
  verifyEmail: vi.fn(),
  resendVerification: vi.fn(),
}));

function renderAt(state?: { email: string }) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/verification-pending", state }]}>
      <VerificationPendingPage />
    </MemoryRouter>,
  );
}

describe("VerificationPendingPage", () => {
  beforeEach(() => vi.mocked(authService.verifyEmail).mockReset().mockResolvedValue(undefined as never));

  it("asks for the email when the page is opened directly, and verifies with it", async () => {
    const user = userEvent.setup();
    renderAt();
    await user.type(screen.getByLabelText(/School email/), " mina@wmsu.edu.ph ");
    await user.type(screen.getByLabelText(/One-time code/), "123456");
    await user.click(screen.getByRole("button", { name: "Verify Email" }));
    expect(authService.verifyEmail).toHaveBeenCalledWith({ email: "mina@wmsu.edu.ph", code: "123456" });
  });

  it("uses the email from signup without asking for it again", async () => {
    const user = userEvent.setup();
    renderAt({ email: "mina@wmsu.edu.ph" });
    expect(screen.queryByLabelText(/School email/)).toBeNull();
    await user.type(screen.getByLabelText(/One-time code/), "123456");
    await user.click(screen.getByRole("button", { name: "Verify Email" }));
    expect(authService.verifyEmail).toHaveBeenCalledWith({ email: "mina@wmsu.edu.ph", code: "123456" });
  });
});
