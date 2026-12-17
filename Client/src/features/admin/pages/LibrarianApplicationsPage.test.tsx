// @vitest-environment jsdom
import { pickOption } from "@/test/pickOption";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibrarianApplication } from "@/types";
import LibrarianApplicationsPage from "./LibrarianApplicationsPage";

const m = vi.hoisted(() => ({
  list: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/services/adminService", () => ({
  listLibrarianApplications: m.list,
  approveLibrarianApplication: m.approve,
  rejectLibrarianApplication: m.reject,
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: m.success, info: m.info, error: m.error }) }));

const base: LibrarianApplication = {
  id: "7", email: "rae@wmsu.edu.ph", firstName: "Rae", lastName: "Santos", studentNumber: "2021-0007", note: "I help at the desk", employeeNumber: null,
  status: "Pending", submittedAt: "2026-12-01T03:00:00Z", reviewedAt: null, reviewedBy: null, reason: null, roleCode: null, userId: null,
};
const approved: LibrarianApplication = {
  ...base, id: "8", email: "ok@wmsu.edu.ph", firstName: "Ok", status: "Approved", reviewedAt: "2026-12-02T03:00:00Z",
  reviewedBy: { id: "1", name: "Ada Admin" }, roleCode: "LIBRARIAN_FULL", userId: "9",
};
const rejected: LibrarianApplication = {
  ...base, id: "9", email: "no@wmsu.edu.ph", firstName: "No", status: "Rejected", reviewedAt: "2026-12-02T03:00:00Z",
  reviewedBy: { id: "1", name: "Ada Admin" }, reason: "Missing ID",
};
const rows: Record<string, LibrarianApplication[]> = { Pending: [base], Approved: [approved], Rejected: [rejected] };

const open = () => render(<MemoryRouter><LibrarianApplicationsPage /></MemoryRouter>);

describe("LibrarianApplicationsPage", () => {
  beforeEach(() => {
    Object.values(m).forEach((f) => f.mockReset());
    m.list.mockImplementation(async (status: string) => ({ data: rows[status], meta: { page: 1, pageSize: 20, total: rows[status].length } }));
    m.approve.mockResolvedValue({ application: approved, emailSent: true });
    m.reject.mockResolvedValue({ application: rejected, emailSent: true });
  });

  // CA4
  it("renders rows for each tab and shows applicant fields and no employee-number or password input", async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByText("Rae Santos")).toBeTruthy();
    expect(screen.getByText("2021-0007")).toBeTruthy();
    expect(screen.getByText("I help at the desk")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: /Approved/ }));
    expect(await screen.findByText("ok@wmsu.edu.ph")).toBeTruthy();
    expect(screen.getByText(/by Ada Admin/)).toBeTruthy();
    expect(screen.getByText("Librarian – Everything")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();

    await user.click(screen.getByRole("tab", { name: /Rejected/ }));
    expect(await screen.findByText("Missing ID")).toBeTruthy();
    expect(m.list).toHaveBeenLastCalledWith("Rejected", 1);
    expect(document.body.textContent).not.toMatch(/password/i);
    expect(screen.queryByLabelText(/employee/i)).toBeNull();
  });

  // CA5
  it("approve needs a role and sends the chosen roleCode", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText(/employee/i)).toBeNull();
    const submit = within(dialog).getByRole("button", { name: "Approve" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await user.click(submit);
    expect(m.approve).not.toHaveBeenCalled();

    await pickOption(user, within(dialog).getByRole("combobox", { name: /Role/ }), /Circulation/);
    await user.click(submit);
    await waitFor(() => expect(m.approve).toHaveBeenCalledWith("7", "LIBRARIAN_CIRCULATION"));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Approved — ok@wmsu.edu.ph now has librarian access."));
    expect(m.info).not.toHaveBeenCalled();
    await waitFor(() => expect(m.list).toHaveBeenCalledTimes(2));
  });

  // CA6
  it("reject needs a reason and sends it trimmed", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Reject" }) as HTMLButtonElement;
    await user.type(within(dialog).getByLabelText(/Reason/), "   ");
    expect(submit.disabled).toBe(true);
    await user.click(submit);
    expect(m.reject).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText(/Reason/), "  Missing ID  ");
    await user.click(submit);
    await waitFor(() => expect(m.reject).toHaveBeenCalledWith("7", "Missing ID"));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Application rejected."));
  });

  // CA7
  it("warns when the email could not be sent", async () => {
    const user = userEvent.setup();
    m.approve.mockResolvedValue({ application: approved, emailSent: false });
    open();
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog");
    await pickOption(user, within(dialog).getByRole("combobox", { name: /Role/ }), /Everything/);
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(m.info).toHaveBeenCalledWith("Approved — ok@wmsu.edu.ph now has librarian access, but the email could not be sent."));
    expect(m.success).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and shows the server error on a 409", async () => {
    const user = userEvent.setup();
    const { ApiError } = await import("@/utils/errors");
    m.approve.mockRejectedValue(new ApiError("CONFLICT", "This account is not active.", 409));
    open();
    await user.click(await screen.findByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog");
    await pickOption(user, within(dialog).getByRole("combobox", { name: /Role/ }), /Everything/);
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    expect(await within(dialog).findByText("This account is not active.")).toBeTruthy();
  });
});
