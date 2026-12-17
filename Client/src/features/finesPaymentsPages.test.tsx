// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  listFinesPage: vi.fn(),
  listPaymentsPage: vi.fn(),
  getUnpaidFineById: vi.fn(),
  recordPayment: vi.fn(),
  waiveFine: vi.fn(),
  voidPayment: vi.fn(),
  listAuditLogs: vi.fn(),
  listAcademicTerms: vi.fn(),
  user: {
    id: "admin", email: "admin@example.test", role: "ADMIN", accountStatus: "ACTIVE",
    emailVerifiedAt: null, emailVerified: true, displayName: "Admin",
    student: null, librarian: null,
  },
}));

vi.mock("@/services/finesService", () => ({
  listFinesPage: mocks.listFinesPage,
  listPaymentsPage: mocks.listPaymentsPage,
  getUnpaidFineById: mocks.getUnpaidFineById,
  recordPayment: mocks.recordPayment,
  waiveFine: mocks.waiveFine,
  voidPayment: mocks.voidPayment,
  listFines: vi.fn(),
  listPayments: vi.fn(),
  getMyPenalties: vi.fn(),
}));
vi.mock("@/services/adminService", () => ({
  listAuditLogs: mocks.listAuditLogs,
  listAcademicTerms: mocks.listAcademicTerms,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const fine = {
  id: "41", penaltyId: "41", amount: 200, paidAmount: 0, balance: 200,
  status: "UNPAID", fineType: "DAMAGED_BOOK", fineTypeLabel: "Damaged Book",
  recordedAt: "2026-10-24T10:00:00.000Z", student: {
    id: "7", userId: "9", studentNumber: "SN-7", firstName: "Ada", lastName: "Lovelace",
  },
  bookTitle: "Algorithms", book: { id: "12", title: "Algorithms", isbn: "9781234567890" },
  loanId: "17", notes: null,
};

let FinesManagementPage: typeof import("./librarian/pages/FinesManagementPage").default;
let PaymentRecordingPage: typeof import("./librarian/pages/PaymentRecordingPage").default;
let AuditLogsPage: typeof import("./admin/pages/AuditLogsPage").default;
let AcademicTermsPage: typeof import("./admin/pages/AcademicTermsPage").default;

beforeAll(async () => {
  [FinesManagementPage, PaymentRecordingPage, AuditLogsPage, AcademicTermsPage] = await Promise.all([
    import("./librarian/pages/FinesManagementPage").then((module) => module.default),
    import("./librarian/pages/PaymentRecordingPage").then((module) => module.default),
    import("./admin/pages/AuditLogsPage").then((module) => module.default),
    import("./admin/pages/AcademicTermsPage").then((module) => module.default),
  ]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("separated fines and payments pages", () => {
  it("keeps payment recording controls off the Fines page", async () => {
    mocks.listFinesPage.mockResolvedValue({ data: [fine], meta: { page: 1, pageSize: 15, total: 1 } });
    render(<MemoryRouter><FinesManagementPage /></MemoryRouter>);

    expect(await screen.findByRole("link", { name: "Record payment" })).toBeTruthy();
    expect(screen.queryByLabelText("Official receipt no.")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Payment history" })).toBeNull();
  });

  it("preselects a fine and locks the full payment amount while requiring a receipt", async () => {
    mocks.listFinesPage.mockResolvedValue({ data: [fine], meta: { page: 1, pageSize: 15, total: 1 } });
    mocks.listPaymentsPage.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 }, summary: { online: { count: 0, amount: 0 }, cash: { count: 0, amount: 0 }, total: { count: 0, amount: 0 } } });
    mocks.getUnpaidFineById.mockResolvedValue(fine);
    render(<MemoryRouter initialEntries={["/staff/payments?fineId=41"]}><PaymentRecordingPage /></MemoryRouter>);

    const amount = await screen.findByLabelText("Amount (₱)") as HTMLInputElement;
    const receipt = screen.getByLabelText(/Official receipt no\./) as HTMLInputElement;
    expect(amount.readOnly).toBe(true);
    expect(amount.value).toBe("200");
    expect(receipt.required).toBe(true);
    expect(screen.getAllByText(/Ada Lovelace/).length).toBeGreaterThan(0);
  });

  it("lets an admin void a completed payment with a reason and shows voided ones with theirs", async () => {
    const payment = {
      id: "5", fineId: "41", amount: 200, paymentMethod: "CASH", referenceNumber: "OR-123", receiptNo: "OR-123",
      paidAt: "2026-10-24T11:00:00.000Z", recordedByUserId: "3", recordedByName: "Staff", fineType: "DAMAGED_BOOK",
      fineTypeLabel: "Damaged Book", bookTitle: "Algorithms", paymentStatus: "COMPLETED",
      student: { id: "7", studentNumber: "SN-7", firstName: "Ada", lastName: "Lovelace" },
    };
    const voided = { ...payment, id: "6", receiptNo: "OR-9", paymentStatus: "VOIDED", voidReason: "Wrong student", voidedByName: "Ada Admin" };
    mocks.listFinesPage.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } });
    mocks.listPaymentsPage.mockResolvedValue({ data: [payment, voided], meta: { page: 1, pageSize: 15, total: 2 }, summary: { online: { count: 0, amount: 0 }, cash: { count: 0, amount: 0 }, total: { count: 0, amount: 0 } } });
    mocks.voidPayment.mockResolvedValue({ ...payment, paymentStatus: "VOIDED" });
    render(<MemoryRouter><PaymentRecordingPage /></MemoryRouter>);

    expect(await screen.findByText(/Wrong student/)).toBeTruthy();
    const voidButtons = screen.getAllByRole("button", { name: "Void" });
    expect(voidButtons).toHaveLength(1); // only the completed payment
    fireEvent.click(voidButtons[0]!);
    const confirm = await screen.findByRole("button", { name: "Void payment" });
    fireEvent.click(confirm);
    expect(await screen.findByText("A reason is required.")).toBeTruthy();
    expect(mocks.voidPayment).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Recorded on the wrong student" } });
    fireEvent.click(screen.getByRole("button", { name: "Void payment" }));
    await waitFor(() => expect(mocks.voidPayment).toHaveBeenCalledWith("5", "Recorded on the wrong student"));
  });

  it("U11: renders an online payment in the staff list", async () => {
    mocks.listFinesPage.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } });
    mocks.listPaymentsPage.mockResolvedValue({ data: [{
      id: "7", fineId: "41", amount: 100, feeAmount: 13, paymentMethod: "ONLINE", referenceNumber: "PF41T1", receiptNo: "PF41T1",
      paidAt: "2026-10-24T11:00:00.000Z", recordedByUserId: "3", recordedByName: "Ada", fineType: "DAMAGED_BOOK",
      fineTypeLabel: "Damaged Book", bookTitle: "Algorithms", paymentStatus: "COMPLETED",
      student: { id: "7", studentNumber: "SN-7", firstName: "Ada", lastName: "Lovelace" },
    }], meta: { page: 1, pageSize: 15, total: 1 }, summary: { online: { count: 1, amount: 100 }, cash: { count: 0, amount: 0 }, total: { count: 1, amount: 100 } } });
    render(<MemoryRouter><PaymentRecordingPage /></MemoryRouter>);

    expect(await screen.findByText("PF41T1")).toBeTruthy();
    expect(screen.getAllByText("Online").length).toBeGreaterThan(1); // filter tab + the Method cell
  });

  it("filters history by method (back to page 1) and shows the server summary without any fee", async () => {
    const summary = { online: { count: 12, amount: 1450 }, cash: { count: 30, amount: 3000 }, total: { count: 42, amount: 4450 } };
    mocks.listFinesPage.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } });
    const row = {
      id: "5", fineId: "41", amount: 200, paymentMethod: "CASH", referenceNumber: "OR-123", receiptNo: "OR-123",
      paidAt: "2026-10-24T11:00:00.000Z", recordedByUserId: "3", recordedByName: "Staff", fineType: "DAMAGED_BOOK",
      fineTypeLabel: "Damaged Book", bookTitle: "Algorithms", paymentStatus: "COMPLETED",
      student: { id: "7", studentNumber: "SN-7", firstName: "Ada", lastName: "Lovelace" },
    };
    mocks.listPaymentsPage.mockResolvedValue({ data: [row], meta: { page: 1, pageSize: 15, total: 40 }, summary });
    render(<MemoryRouter><PaymentRecordingPage /></MemoryRouter>);

    const totals = await screen.findByLabelText("Payment totals");
    expect(totals.textContent).toBe("Online: 12 · ₱1,450.00Cash: 30 · ₱3,000.00Total: 42 · ₱4,450.00");
    expect(screen.queryByText(/fee/i)).toBeNull();
    expect(mocks.listPaymentsPage).toHaveBeenLastCalledWith(expect.objectContaining({ method: undefined, page: 1 }));

    fireEvent.click(await screen.findByRole("button", { name: /next/i }));
    await waitFor(() => expect(mocks.listPaymentsPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    fireEvent.click(screen.getByRole("tab", { name: "Online" }));
    await waitFor(() => expect(mocks.listPaymentsPage).toHaveBeenLastCalledWith(expect.objectContaining({ method: "ONLINE", page: 1 })));
    expect(screen.getByLabelText("Payment totals").textContent).toBe(totals.textContent); // summary is whatever the server sent
    fireEvent.click(screen.getByRole("tab", { name: "Cash" }));
    await waitFor(() => expect(mocks.listPaymentsPage).toHaveBeenLastCalledWith(expect.objectContaining({ method: "CASH", page: 1 })));
  });

  it("hides the Void action from librarians", async () => {
    const librarian = { ...mocks.user, role: "LIBRARIAN" };
    const original = mocks.user;
    mocks.user = librarian;
    try {
      mocks.listFinesPage.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } });
      mocks.listPaymentsPage.mockResolvedValue({ data: [{
        id: "5", fineId: "41", amount: 200, paymentMethod: "CASH", referenceNumber: "OR-123", receiptNo: "OR-123",
        paidAt: "2026-10-24T11:00:00.000Z", recordedByUserId: "3", recordedByName: "Staff", fineType: "DAMAGED_BOOK",
        fineTypeLabel: "Damaged Book", bookTitle: "Algorithms", paymentStatus: "COMPLETED",
        student: { id: "7", studentNumber: "SN-7", firstName: "Ada", lastName: "Lovelace" },
      }], meta: { page: 1, pageSize: 15, total: 1 }, summary: { online: { count: 0, amount: 0 }, cash: { count: 0, amount: 0 }, total: { count: 0, amount: 0 } } });
      render(<MemoryRouter><PaymentRecordingPage /></MemoryRouter>);
      expect(await screen.findByText("OR-123")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Void" })).toBeNull();
    } finally {
      mocks.user = original;
    }
  });

  it("exposes the action filter on Audit Logs", async () => {
    mocks.listAuditLogs.mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } });
    render(<MemoryRouter><AuditLogsPage /></MemoryRouter>);

    const action = await screen.findByRole("combobox", { name: "Action" });
    expect(action.textContent).toContain("All actions");
    fireEvent.click(action);
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options[0]).toBe("All actions");
    expect(options).toContain("Waived a fine");
    expect(options).toContain("Recorded a payment");
  });

  it("says a dateless search covers the last 12 months, and drops the note once a date is picked", async () => {
    const meta = { page: 1, pageSize: 15, total: 0, searchFrom: "2025-12-04" };
    mocks.listAuditLogs.mockResolvedValue({ data: [], meta });
    render(<MemoryRouter><AuditLogsPage /></MemoryRouter>);
    const note = /Searching the last 12 months/;

    await screen.findByLabelText("Action");
    expect(screen.queryByText(note)).toBeNull();

    fireEvent.change(screen.getByPlaceholderText(/Search summary/), { target: { value: "waived" } });
    expect(await screen.findByText(note)).toBeTruthy();
    expect(screen.getByText(/since 2025-12-04/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2024-01-01" } });
    await waitFor(() => expect(screen.queryByText(note)).toBeNull());
  });

  it("renders the terms list with live write actions", async () => {
    mocks.listAcademicTerms.mockResolvedValue([{
      id: "2", name: "Second Semester", startDate: "2026-01-01", endDate: "2026-05-31",
      corDeadline: "2026-01-15", status: "ACTIVE",
    }]);
    render(<MemoryRouter><AcademicTermsPage /></MemoryRouter>);

    expect(await screen.findByText("Second Semester")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add term" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });
});
