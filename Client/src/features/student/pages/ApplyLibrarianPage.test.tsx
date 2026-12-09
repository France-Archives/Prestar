// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ApplyLibrarianPage from "./ApplyLibrarianPage";

const svc = vi.hoisted(() => ({ getMyLibrarianApplication: vi.fn(), applyForLibrarian: vi.fn() }));
vi.mock("@/services/authService", () => svc);

const mine = (over = {}) => ({ id: "1", status: "Pending", note: null, submittedAt: "2026-12-01T03:00:00Z", reviewReason: null, approvedRoleCode: null, ...over });

describe("ApplyLibrarianPage", () => {
  beforeEach(() => {
    Object.values(svc).forEach((f) => f.mockReset());
    svc.getMyLibrarianApplication.mockResolvedValue(null);
  });

  it("with no application shows the form and sends the trimmed note", async () => {
    const user = userEvent.setup();
    svc.applyForLibrarian.mockResolvedValue(mine());
    render(<ApplyLibrarianPage />);
    await user.type(await screen.findByLabelText(/Note/), "  I help at the desk ");
    await user.click(screen.getByRole("button", { name: "Send application" }));
    await waitFor(() => expect(svc.applyForLibrarian).toHaveBeenCalledWith("I help at the desk"));
    expect(await screen.findByText(/Waiting for an admin/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send application" })).toBeNull();
  });

  it("pending shows waiting and no form", async () => {
    svc.getMyLibrarianApplication.mockResolvedValue(mine());
    render(<ApplyLibrarianPage />);
    expect(await screen.findByText(/Waiting for an admin/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send application" })).toBeNull();
  });

  it("rejected shows the reason and lets the student apply again", async () => {
    const user = userEvent.setup();
    svc.getMyLibrarianApplication.mockResolvedValue(mine({ status: "Rejected", reviewReason: "Not enough hours" }));
    render(<ApplyLibrarianPage />);
    expect(await screen.findByText(/Not enough hours/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Apply again" }));
    expect(screen.getByRole("button", { name: "Send application" })).toBeTruthy();
  });

  it("approved points to Switch role and has no form", async () => {
    svc.getMyLibrarianApplication.mockResolvedValue(mine({ status: "Approved" }));
    render(<ApplyLibrarianPage />);
    expect(await screen.findByText(/Switch role/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send application" })).toBeNull();
  });

  it("shows the server message when sending fails", async () => {
    const user = userEvent.setup();
    const { ApiError } = await import("@/utils/errors");
    svc.applyForLibrarian.mockRejectedValue(new ApiError("CONFLICT", "You already have librarian access.", 409));
    render(<ApplyLibrarianPage />);
    await user.click(await screen.findByRole("button", { name: "Send application" }));
    expect(await screen.findByText("You already have librarian access.")).toBeTruthy();
  });
});
