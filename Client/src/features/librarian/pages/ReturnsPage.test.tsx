// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Paginated, StaffLoan } from "@/types";

const svc = vi.hoisted(() => ({ listActiveLoans: vi.fn(), listClosedLoansPage: vi.fn(), lookupDeskCode: vi.fn(), returnLoan: vi.fn(), markLoanLost: vi.fn(), simulateLoan: vi.fn() }));
const auth = vi.hoisted(() => ({ role: "LIBRARIAN" as "LIBRARIAN" | "ADMIN" }));
const admin = vi.hoisted(() => ({ listSettings: vi.fn() }));
vi.mock("@/services/librarianService", () => svc);
vi.mock("@/services/adminService", () => admin);
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { MemoryRouter } from "react-router-dom";
import { ReturnsPanel } from "./ReturnsPage";

// The panel always sits under the router; the camera scan page hands it a code as ?code=.
const renderPanel = (url = "/staff/returns") => render(<MemoryRouter initialEntries={[url]}><ReturnsPanel /></MemoryRouter>);

const loan = (id: string, student: [string, string, string, string], bookTitle: string, copyBarcode: string): StaffLoan => ({
  id, bookId: id, bookTitle, copyId: id, copyBarcode, status: "ACTIVE",
  borrowedAt: "2026-11-01T00:00:00Z", dueAt: "2026-12-30T00:00:00Z", returnedAt: null, renewedCount: 0, overdueDays: 0,
  student: { id: student[0], studentNumber: student[1], firstName: student[2], lastName: student[3] },
});
const closedLoan = (id: string, student: [string, string, string, string], bookTitle: string): StaffLoan => ({
  ...loan(id, student, bookTitle, `CL-${id}`), status: "RETURNED", returnedAt: "2026-11-20T00:00:00Z",
});
const closedPage = (rows: StaffLoan[], total: number, page = 1): Paginated<StaffLoan> => ({ data: rows, meta: { page, pageSize: 15, total } });
const lastClosedCall = () => svc.listClosedLoansPage.mock.calls.at(-1)![0];
const ana: [string, string, string, string] = ["s1", "2024-0001", "Ana", "Reyes"];
const ben: [string, string, string, string] = ["s2", "2024-0002", "Ben", "Cruz"];
const cy: [string, string, string, string] = ["s3", "2024-0003", "Cy", "Lim"];
const found = (s: [string, string, string, string]) => ({ id: s[0], studentNumber: s[1], firstName: s[2], lastName: s[3], program: null, email: "x@y.z", accountStatus: "ACTIVE", kind: "RETURN" as const, requestIds: null, loanIds: null as string[] | null });

beforeEach(() => {
  svc.listActiveLoans.mockResolvedValue([
    loan("1", ana, "Clean Code", "ACC-0042"),
    loan("2", ben, "Refactoring", "ACC-0077"),
  ]);
  svc.listClosedLoansPage.mockResolvedValue(closedPage([], 0));
});
afterEach(() => { cleanup(); auth.role = "LIBRARIAN"; admin.listSettings.mockReset(); Object.values(svc).forEach((m) => m.mockReset()); });

const search = () => screen.getByPlaceholderText("Search student, number, copy code or book title…");
const lookupBox = () => screen.getByLabelText("Scan or type the student's code");

describe("ReturnsPanel", () => {
  it.each([["ACC-0042", "Ana Reyes"], ["refactor", "Ben Cruz"]])("search %s finds the right loan", async (needle, who) => {
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.type(search(), needle);
    await waitFor(() => expect(screen.queryByText(who === "Ana Reyes" ? "Ben Cruz" : "Ana Reyes")).toBeNull());
    expect(screen.getByText(who)).toBeTruthy();
  });

  it("a code lookup shows only that student's loans, expanded, and Clear restores the list", async () => {
    svc.lookupDeskCode.mockResolvedValue(found(ben));
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
    expect((await screen.findAllByText("Refactoring")).length).toBeGreaterThan(0); // her loans open in the modal
    expect(screen.queryByText("Ana Reyes")).toBeNull();
    expect(screen.getByText("Showing", { exact: false }).textContent).toContain("Ben Cruz");
    expect(screen.getByText("Showing", { exact: false }).textContent).toContain("2024-0002");
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText("Ana Reyes")).toBeTruthy();
    expect((lookupBox() as HTMLInputElement).value).toBe("");
  });

  it("a return code shows only the loans in it, each with its own Return", async () => {
    svc.listActiveLoans.mockResolvedValue([loan("1", ana, "Clean Code", "ACC-1"), loan("2", ana, "Refactoring", "ACC-2"), loan("3", ana, "Third Book", "ACC-3")]);
    svc.lookupDeskCode.mockResolvedValue({ ...found(ana), loanIds: ["1", "3"] });
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
    expect((await screen.findAllByText("Clean Code")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Third Book").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Refactoring")).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: /^Return/ })).toHaveLength(2);
  });

  it("opened from the camera scan page, it looks up the scanned code and shows only its loans", async () => {
    svc.listActiveLoans.mockResolvedValue([loan("1", ana, "Clean Code", "ACC-1"), loan("2", ana, "Refactoring", "ACC-2")]);
    svc.lookupDeskCode.mockResolvedValue({ ...found(ana), loanIds: ["1"] });
    renderPanel("/staff/returns?code=3F-K7P4QX");
    expect((await screen.findAllByText("Clean Code")).length).toBeGreaterThan(0);
    expect(svc.lookupDeskCode).toHaveBeenCalledWith("3F-K7P4QX");
    expect(screen.queryAllByText("Refactoring")).toHaveLength(0);
  });

  it("a pickup code shows the right message and no loans", async () => {
    svc.lookupDeskCode.mockResolvedValue({ ...found(ben), kind: "PICKUP", requestIds: ["7"] });
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
    expect(await screen.findByText("This code is for picking up books. Use Books to Release.")).toBeTruthy();
    expect(screen.queryByText("Ana Reyes")).toBeNull();
    expect(screen.queryByText("Ben Cruz")).toBeNull();
    expect(screen.queryByText("Refactoring")).toBeNull();
  });

  it("says so when the found student has no active loans", async () => {
    svc.lookupDeskCode.mockResolvedValue(found(cy));
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.type(lookupBox(), "ZZ-111111{Enter}");
    expect(await screen.findByText("No active loans for Cy Lim.")).toBeTruthy();
  });

  it("opens with at most two list requests however many closed loans exist, and counts Closed from the server total", async () => {
    svc.listClosedLoansPage.mockResolvedValue(closedPage([closedLoan("9", ana, "Old Book")], 1000));
    renderPanel();
    await screen.findByText("Ana Reyes");
    expect(await screen.findByRole("tab", { name: /Closed.*1000/ })).toBeTruthy();
    expect(svc.listActiveLoans).toHaveBeenCalledTimes(1);
    expect(svc.listClosedLoansPage).toHaveBeenCalledTimes(1);
    expect(lastClosedCall()).toEqual({ search: undefined, page: 1, pageSize: 15 });
  });

  it("groups all of a student's active loans and counts only the overdue ones", async () => {
    svc.listActiveLoans.mockResolvedValue([
      { ...loan("1", ana, "Clean Code", "ACC-1"), overdueDays: 3 },
      loan("2", ana, "Refactoring", "ACC-2"),
      loan("3", ben, "Dune", "ACC-3"),
    ]);
    renderPanel();
    await screen.findByText("Ana Reyes");
    expect(screen.getByRole("tab", { name: /Active loans.*3/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Overdue.*1/ })).toBeTruthy();
    expect(screen.getByText("2 loans")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: /Overdue/ }));
    expect(screen.getByText("1 loan")).toBeTruthy();
    expect(screen.queryByText("Ben Cruz")).toBeNull();
  });

  it("pages the Closed tab on the server and searches there, back on page 1", async () => {
    svc.listClosedLoansPage.mockImplementation(async ({ page = 1 }) => closedPage([closedLoan(String(10 + page), ana, `Closed Book ${page}`)], 40, page));
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.click(screen.getByRole("tab", { name: /Closed/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Ana Reyes/ }));
    expect((await screen.findAllByText("Closed Book 1")).length).toBeGreaterThan(0);
    expect(screen.getByText(/1–15 of 40/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(lastClosedCall().page).toBe(2));
    const calls = svc.listClosedLoansPage.mock.calls.length;
    await userEvent.type(search(), "gone");
    await waitFor(() => expect(lastClosedCall()).toEqual({ search: "gone", page: 1, pageSize: 15 }));
    expect(svc.listClosedLoansPage).toHaveBeenCalledTimes(calls + 1);
  });

  it("shows only the latest closed search when an older response arrives last", async () => {
    const pending = new Map<string, (value: Paginated<StaffLoan>) => void>();
    svc.listClosedLoansPage.mockImplementation(({ search: s }: { search?: string }) =>
      s ? new Promise((resolve) => { pending.set(s, resolve); }) : Promise.resolve(closedPage([], 0)));
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.click(screen.getByRole("tab", { name: /Closed/ }));
    await userEvent.type(search(), "a");
    await waitFor(() => expect(pending.has("a")).toBe(true));
    await userEvent.type(search(), "b");
    await waitFor(() => expect(pending.has("ab")).toBe(true));
    pending.get("ab")!(closedPage([closedLoan("1", ben, "Fresh Title")], 1));
    await userEvent.click(await screen.findByRole("button", { name: /Ben Cruz/ }));
    await screen.findAllByText("Fresh Title");
    pending.get("a")!(closedPage([closedLoan("2", cy, "Stale Title")], 1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Cy Lim")).toBeNull();
    expect(screen.getAllByText("Fresh Title").length).toBeGreaterThan(0);
  });

  it("with a scanned student, Closed asks the server for that student's number and shows only their loans", async () => {
    svc.lookupDeskCode.mockResolvedValue(found(ben));
    svc.listClosedLoansPage.mockImplementation(async ({ search: s }: { search?: string }) =>
      s === "2024-0002" ? closedPage([closedLoan("5", ben, "Ben Closed Book")], 1) : closedPage([closedLoan("6", ana, "Ana Closed Book")], 1));
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
    await screen.findAllByText("Refactoring");
    await userEvent.click(screen.getByRole("tab", { name: /Closed/ }));
    await userEvent.click((await screen.findAllByRole("button", { name: "View loans for Ben Cruz" }))[0]);
    expect((await screen.findAllByText("Ben Closed Book")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Ana Closed Book")).toBeNull();
    expect(lastClosedCall()).toMatchObject({ search: "2024-0002", page: 1 });
  });

  it("reloads active loans and the same closed page after marking a loan lost", async () => {
    svc.listClosedLoansPage.mockImplementation(async ({ page = 1 }) => closedPage([closedLoan(String(10 + page), cy, `Closed ${page}`)], 40, page));
    svc.markLoanLost.mockResolvedValue({ amount: 500 });
    renderPanel();
    await screen.findByText("Ana Reyes");
    await userEvent.click(screen.getByRole("tab", { name: /Closed/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Next page" }));
    await waitFor(() => expect(lastClosedCall().page).toBe(2));
    await userEvent.click(screen.getByRole("tab", { name: /Active loans/ }));
    await userEvent.click(screen.getByRole("button", { name: /Ana Reyes/ }));
    await userEvent.click(screen.getByRole("button", { name: "Mark lost" }));
    await userEvent.type(await screen.findByLabelText(/Notes/), "spoke with the student");
    await userEvent.click(screen.getByRole("button", { name: "Mark as lost" }));
    await waitFor(() => expect(svc.listActiveLoans).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(lastClosedCall().page).toBe(2));
    expect(svc.listClosedLoansPage.mock.calls.filter(([p]) => p.page === 2).length).toBe(2);
  });
});

describe("ReturnsPanel demo tools (Simulate)", () => {
  const setting = (value: number) => [{ key: "DEMO_TOOLS", value, valueType: "NUMBER", description: "", updatedAt: null }];
  const open = async () => {
    renderPanel();
    await userEvent.click((await screen.findAllByRole("button", { name: "View loans for Ana Reyes" }))[0]);
  };

  it("is hidden when the switch is off", async () => {
    auth.role = "ADMIN"; admin.listSettings.mockResolvedValue(setting(0));
    await open();
    await screen.findAllByText("Clean Code");
    expect(screen.queryByRole("button", { name: "Simulate" })).toBeNull();
  });

  it("is hidden for a librarian even with the switch on, and settings are not even read", async () => {
    admin.listSettings.mockResolvedValue(setting(1));
    await open();
    await screen.findAllByText("Clean Code");
    expect(screen.queryByRole("button", { name: "Simulate" })).toBeNull();
    expect(admin.listSettings).not.toHaveBeenCalled();
  });

  it("admin with the switch on sees four choices; one calls the endpoint and refreshes the list", async () => {
    auth.role = "ADMIN"; admin.listSettings.mockResolvedValue(setting(1)); svc.simulateLoan.mockResolvedValue({});
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Simulate" }));
    for (const name of ["Due tomorrow", "Overdue (1 day)", "Overdue more than 3 days", "Back to normal"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    const before = svc.listActiveLoans.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: "Overdue more than 3 days" }));
    await waitFor(() => expect(svc.simulateLoan).toHaveBeenCalledWith("1", "OVERDUE_4"));
    await waitFor(() => expect(svc.listActiveLoans.mock.calls.length).toBeGreaterThan(before));
  });

  it("shows the error when the call fails and keeps the menu open", async () => {
    auth.role = "ADMIN"; admin.listSettings.mockResolvedValue(setting(1)); svc.simulateLoan.mockRejectedValue(new Error("Demo tools are off."));
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Simulate" }));
    await userEvent.click(screen.getByRole("button", { name: "Due tomorrow" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Demo tools are off.");
    expect(screen.getByRole("button", { name: "Back to normal" })).toBeTruthy();
  });
});
