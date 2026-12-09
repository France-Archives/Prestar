// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/utils/errors";
import LibrarianApplicationPage from "./LibrarianApplicationPage";

const svc = vi.hoisted(() => ({
  applyAsLibrarian: vi.fn(),
  verifyLibrarianApplication: vi.fn(),
  resendLibrarianApplicationCode: vi.fn(),
}));
vi.mock("@/services/authService", () => svc);

const PASSWORD = "SecurePass123!";

async function fillForm(user: ReturnType<typeof userEvent.setup>, over: Partial<Record<string, string>> = {}) {
  const v = { first: "Rae", last: "Santos", email: "rae@wmsu.edu.ph", emp: "E-100", pw: PASSWORD, confirm: PASSWORD, ...over };
  if (v.first) await user.type(screen.getByLabelText(/First name/i), v.first);
  if (v.last) await user.type(screen.getByLabelText(/Last name/i), v.last);
  if (v.email) await user.type(screen.getByLabelText(/WMSU email/i), v.email);
  if (v.emp) await user.type(screen.getByLabelText(/Employee number/i), v.emp);
  if (v.pw) await user.type(screen.getByLabelText(/^Password\s*\*?$/i), v.pw);
  if (v.confirm) await user.type(screen.getByLabelText(/Confirm password/i), v.confirm);
  await user.click(screen.getByRole("button", { name: "Send code" }));
}

const open = () => render(<MemoryRouter><LibrarianApplicationPage /></MemoryRouter>);

describe("LibrarianApplicationPage", () => {
  beforeEach(() => {
    Object.values(svc).forEach((f) => f.mockReset());
    svc.applyAsLibrarian.mockResolvedValue({ message: "sent", email: "rae@wmsu.edu.ph", cooldownSeconds: 120 });
    svc.verifyLibrarianApplication.mockResolvedValue("Application sent.");
    svc.resendLibrarianApplicationCode.mockResolvedValue({ message: "sent", email: "rae@wmsu.edu.ph", cooldownSeconds: 120 });
  });

  // CA1
  it.each([
    ["a non-WMSU email", { email: "rae@gmail.com" }, /@wmsu\.edu\.ph/],
    ["a weak password", { pw: "abc", confirm: "abc" }, /characters with a letter and a number/],
    ["mismatched passwords", { confirm: "Different123!" }, /Passwords do not match/],
    ["a missing first name", { first: "" }, /First name is required/i],
    ["a missing employee number", { emp: "" }, /Employee number is required/i],
  ])("blocks the call for %s", async (_name, over, message) => {
    const user = userEvent.setup();
    open();
    await fillForm(user, over);
    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
    expect(svc.applyAsLibrarian).not.toHaveBeenCalled();
  });

  // CA2
  it("goes form, code, success and calls the three services with the right args", async () => {
    const user = userEvent.setup();
    open();
    await fillForm(user);
    await waitFor(() => expect(svc.applyAsLibrarian).toHaveBeenCalledWith({
      firstName: "Rae", lastName: "Santos", email: "rae@wmsu.edu.ph", employeeNumber: "E-100", password: PASSWORD,
    }));

    const resend = await screen.findByRole("button", { name: /Resend code in \d+s/ });
    expect((resend as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Submit application" }) as HTMLButtonElement).disabled).toBe(true);

    await user.type(screen.getByLabelText(/One-time code/i), "12a3456");
    await user.click(screen.getByRole("button", { name: "Submit application" }));
    await waitFor(() => expect(svc.verifyLibrarianApplication).toHaveBeenCalledWith({ email: "rae@wmsu.edu.ph", code: "123456" }));
    expect(await screen.findByText(/rae@wmsu\.edu\.ph once an admin reviews it/)).toBeTruthy();

    // resend is its own call (the countdown is shown on the code step; use a fresh render)
    expect(svc.resendLibrarianApplicationCode).not.toHaveBeenCalled();
  });

  it("resend calls the service with the email once the countdown is over", async () => {
    const user = userEvent.setup();
    svc.applyAsLibrarian.mockResolvedValue({ message: "sent", email: "rae@wmsu.edu.ph", cooldownSeconds: 0 });
    open();
    await fillForm(user);
    await user.click(await screen.findByRole("button", { name: "Resend code" }));
    await waitFor(() => expect(svc.resendLibrarianApplicationCode).toHaveBeenCalledWith("rae@wmsu.edu.ph"));
  });

  // CA3
  it.each([
    [409, "Unable to apply with this email right now."],
    [429, "Please wait 2 minutes before asking for another code."],
  ])("shows the server's %s message inline", async (status, message) => {
    const user = userEvent.setup();
    svc.applyAsLibrarian.mockRejectedValue(new ApiError(status === 409 ? "CONFLICT" : "RATE_LIMITED", message, status));
    open();
    await fillForm(user);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send code" })).toBeTruthy();
  });

  it("shows a wrong-code error on the code step", async () => {
    const user = userEvent.setup();
    svc.verifyLibrarianApplication.mockRejectedValue(new ApiError("VALIDATION_ERROR", "Incorrect code.", 400));
    open();
    await fillForm(user);
    await user.type(await screen.findByLabelText(/One-time code/i), "111111");
    await user.click(screen.getByRole("button", { name: "Submit application" }));
    expect(await screen.findByText("Incorrect code.")).toBeTruthy();
  });
});
