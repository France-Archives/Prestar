// @vitest-environment jsdom
import { pickOption } from "@/test/pickOption";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Paginated, StaffBorrowingRequest } from "@/types";

const svc = vi.hoisted(() => ({ listStaffBorrowingRequests: vi.fn(), reviewBorrowingRequest: vi.fn(), cancelBorrowingRequestAsStaff: vi.fn() }));
vi.mock("@/services/librarianService", () => svc);
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { BorrowingRequestsPanel } from "./BorrowingRequestsPage";

const request = (n: number, status: StaffBorrowingRequest["status"] = "PENDING", title = `Book ${n}`): StaffBorrowingRequest => ({
  id: String(n), bookId: String(n), bookTitle: title, assignedCopyId: null, requestedDurationDays: 7, status,
  requestedAt: "2026-11-01T00:00:00Z", approvedAt: null, pickupDeadline: null, claimedAt: null, decisionReason: null,
  student: { id: "s1", studentNumber: "2024-0001", firstName: "Ana", lastName: "Reyes" }, copy: null,
});
const page = (rows: StaffBorrowingRequest[], total: number, pageNo = 1): Paginated<StaffBorrowingRequest> => ({ data: rows, meta: { page: pageNo, pageSize: 15, total } });
const lastCall = () => svc.listStaffBorrowingRequests.mock.calls.at(-1)![0];

beforeEach(() => {
  svc.listStaffBorrowingRequests.mockImplementation(async ({ page: p = 1 }) => page([request(p)], 40, p));
});
afterEach(() => { cleanup(); Object.values(svc).forEach((m) => m.mockReset()); });

const renderPanel = () => render(<MemoryRouter><BorrowingRequestsPanel /></MemoryRouter>);
const search = () => screen.getByPlaceholderText("Search student, book or barcode…");

describe("BorrowingRequestsPanel", () => {
  it("shows all statuses with exactly one request", async () => {
    renderPanel();
    await screen.findByText("Book 1");
    expect(svc.listStaffBorrowingRequests).toHaveBeenCalledTimes(1);
    expect(lastCall()).toEqual({ status: undefined, search: undefined, page: 1, pageSize: 15 });
    expect(screen.getByText(/1–15 of 40/)).toBeTruthy();
  });

  it("asks the server for the next page and goes back to page 1 when the status filter changes", async () => {
    renderPanel();
    await screen.findByText("Book 1");
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await screen.findByText("Book 2");
    expect(lastCall().page).toBe(2);
    const calls = svc.listStaffBorrowingRequests.mock.calls.length;
    await pickOption(userEvent.setup(), screen.getByRole("combobox", { name: "Status" }), "Approved");
    await screen.findByText("Book 1");
    expect(svc.listStaffBorrowingRequests).toHaveBeenCalledTimes(calls + 1); // no stray page-2 request with the new status
    expect(lastCall()).toMatchObject({ status: "APPROVED", page: 1 });
  });

  it("searches on the server and resets to page 1", async () => {
    renderPanel();
    await screen.findByText("Book 1");
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await screen.findByText("Book 2");
    const calls = svc.listStaffBorrowingRequests.mock.calls.length;
    await userEvent.type(search(), "needle");
    await waitFor(() => expect(lastCall()).toMatchObject({ search: "needle", page: 1 }));
    expect(svc.listStaffBorrowingRequests).toHaveBeenCalledTimes(calls + 1); // typing is debounced into one request
  });

  it("shows only the latest search even when an older response arrives last", async () => {
    const pending = new Map<string, (value: Paginated<StaffBorrowingRequest>) => void>();
    svc.listStaffBorrowingRequests.mockImplementation(({ search: s }: { search?: string }) =>
      s ? new Promise((resolve) => { pending.set(s, resolve); }) : Promise.resolve(page([request(1)], 1)));
    renderPanel();
    await screen.findByText("Book 1");
    await userEvent.type(search(), "a");
    await waitFor(() => expect(pending.has("a")).toBe(true));
    await userEvent.type(search(), "b");
    await waitFor(() => expect(pending.has("ab")).toBe(true));
    pending.get("ab")!(page([request(7, "PENDING", "Fresh result")], 1));
    await screen.findByText("Fresh result");
    pending.get("a")!(page([request(8, "PENDING", "Stale result")], 1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Stale result")).toBeNull();
    expect(screen.getByText("Fresh result")).toBeTruthy();
  });

  it("reloads the same page with the same filters after approving", async () => {
    renderPanel();
    await screen.findByText("Book 1");
    await pickOption(userEvent.setup(), screen.getByRole("combobox", { name: "Status" }), "Pending");
    await userEvent.click(await screen.findByRole("button", { name: "Next page" }));
    await screen.findByText("Book 2");
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    await userEvent.click(await screen.findByRole("button", { name: "Approve request" }));
    await waitFor(() => expect(svc.reviewBorrowingRequest).toHaveBeenCalledWith("2", "approve", ""));
    await waitFor(() => expect(lastCall()).toMatchObject({ status: "PENDING", page: 2 }));
    expect(svc.listStaffBorrowingRequests.mock.calls.filter(([p]) => p.page === 2 && p.status === "PENDING").length).toBe(2);
  });

  it("steps back a page instead of showing an empty one when the page is gone", async () => {
    renderPanel();
    await screen.findByText("Book 1");
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await screen.findByText("Book 2");
    svc.listStaffBorrowingRequests.mockImplementation(async ({ page: p = 1 }) => (p === 1 ? page([request(1)], 15) : page([], 15, p)));
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    await userEvent.click(await screen.findByRole("button", { name: "Approve request" }));
    expect(await screen.findByText("Book 1")).toBeTruthy();
    expect(lastCall().page).toBe(1);
  });
});
