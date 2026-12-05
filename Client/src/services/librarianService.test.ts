import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/apiClient", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
  apiGet: vi.fn(),
}));

import { apiClient, apiGet } from "@/services/apiClient";
import {
  cancelBorrowingRequestAsStaff,
  claimHandover,
  listClosedLoansPage,
  listStaffBorrowingRequests,
  lookupDeskCode,
  reviewBorrowingRequest,
} from "./librarianService";

beforeEach(() => vi.clearAllMocks());

describe("live librarian service", () => {
  it("submits request-review decisions to the Server contract", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { status: "Rejected" } });

    await expect(reviewBorrowingRequest("41", "reject", "Eligibility documents incomplete")).resolves.toBeUndefined();
    expect(apiClient.post).toHaveBeenCalledWith("/borrow-requests/41/review", {
      decision: "reject",
      remarks: "Eligibility documents incomplete",
    });
  });

  it("does not send a rejection without its required reason", async () => {
    await expect(reviewBorrowingRequest("41", "reject")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it("cancels a request as staff with a trimmed reason, and refuses a blank one", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { status: "Cancelled" } } });
    await cancelBorrowingRequestAsStaff("41", "  Copy damaged ");
    expect(apiClient.post).toHaveBeenCalledWith("/borrow-requests/41/staff-cancel", { reason: "Copy damaged" });

    vi.mocked(apiClient.post).mockClear();
    await expect(cancelBorrowingRequestAsStaff("41", " ")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it("looks a desk code up with the code trimmed and URL-encoded", async () => {
    vi.mocked(apiGet).mockResolvedValue({ id: "7", studentNumber: "2024-1" });
    await expect(lookupDeskCode(" 3F-K7P4QX/ ")).resolves.toMatchObject({ studentNumber: "2024-1" });
    expect(apiGet).toHaveBeenCalledWith("/staff/desk-code/3F-K7P4QX%2F");
  });

  const serverRequest = (id: number, status = "Approved") => ({
    id, bookId: 3, requestedDurationDays: 7, requestedAt: "2026-11-01T00:00:00Z", status, pickupDeadline: "2026-12-30T00:00:00Z",
    book: { id: 3, title: "Clean Code" },
    student: { id: 9, studentNumber: "2024-0001", name: "Ana Reyes" },
    copy: { id: 31, accessionNo: "ACC-0042" },
  });

  it("lists staff requests for every status in one request and maps the page and the held copy", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { requests: [serverRequest(5)], pagination: { total: 40, page: 2, limit: 15, totalPages: 3 } } });
    const result = await listStaffBorrowingRequests({ search: " ana ", page: 2, pageSize: 15 });
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    expect(apiClient.get).toHaveBeenCalledWith("/borrow-requests", {
      params: { status: "Pending,Approved,Rejected,Fulfilled,Cancelled,Expired", search: "ana", id: undefined, page: 2, limit: 15 },
    });
    expect(result.meta).toEqual({ page: 2, pageSize: 15, total: 40 });
    expect(result.data[0]).toMatchObject({ id: "5", status: "APPROVED", copy: { id: "31", barcode: "ACC-0042" }, assignedCopyId: "31" });
  });

  it("claims a handover for a request that would not be on the first page by fetching it by id", async () => {
    vi.mocked(apiClient.get).mockImplementation(async (_url, config) => ({
      data: (config?.params as { id?: string } | undefined)?.id === "777"
        ? { requests: [serverRequest(777)], pagination: { total: 1, page: 1, limit: 1, totalPages: 1 } }
        : { requests: [serverRequest(1)], pagination: { total: 200, page: 1, limit: 1, totalPages: 200 } },
    }));
    vi.mocked(apiClient.post).mockResolvedValue({ data: { id: 12, borrowDate: "2026-12-01", dueDate: "2026-12-08" } });
    await expect(claimHandover("777", { copyBarcode: "ACC-0042" })).resolves.toMatchObject({ bookTitle: "Clean Code", copyBarcode: "ACC-0042" });
    expect(apiClient.get).toHaveBeenCalledTimes(1);
    expect(apiClient.get).toHaveBeenCalledWith("/borrow-requests", { params: expect.objectContaining({ status: "Approved", id: "777" }) });
    expect(apiClient.post).toHaveBeenCalledWith("/borrow-requests/777/confirm-handover", { copy_barcode: "ACC-0042" });
  });

  it("does not claim when the request is not an approved one", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { requests: [], pagination: { total: 0, page: 1, limit: 1, totalPages: 0 } } });
    await expect(claimHandover("778", { copyBarcode: "X" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it("pages closed loans from the Server with Returned and Lost together", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { loans: [], pagination: { total: 1000, page: 3, limit: 15, totalPages: 67 } } });
    const result = await listClosedLoansPage({ search: " 2024-0001 ", page: 3 });
    expect(apiClient.get).toHaveBeenCalledWith("/borrowed-books", { params: { status: "Returned,Lost", search: "2024-0001", page: 3, limit: 15 } });
    expect(result.meta).toEqual({ page: 3, pageSize: 15, total: 1000 });
  });
});
