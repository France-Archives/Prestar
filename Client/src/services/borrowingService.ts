import type { BorrowBatchItemRequest, BorrowBatchItemResult, BorrowingRequest, BorrowingRequestStatus, CreateBorrowingRequest, CreateBorrowingResponse, Loan, LoanStatus, UUID } from "@/types";
import { apiClient } from "@/services/apiClient";
import { ApiError, describeError, fail } from "@/utils/errors";
import { createReservation } from "./reservationsService";

type BackendRow = Record<string, unknown>;

function backendRow(value: unknown): BackendRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid borrowing response.");
  }
  return value as BackendRow;
}

function backendStatus(value: unknown): BorrowingRequestStatus {
  const normalized = typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
  const statuses: Record<string, BorrowingRequestStatus> = {
    PENDING: "PENDING",
    APPROVED: "APPROVED",
    ON_HOLD: "ON_HOLD",
    REJECTED: "RELEASE_REJECTED",
    RELEASE_REJECTED: "RELEASE_REJECTED",
    FULFILLED: "CLAIMED",
    CLAIMED: "CLAIMED",
    EXPIRED: "EXPIRED",
    CANCELLED: "CANCELLED",
  };
  const status = statuses[normalized];
  if (!status) throw new ApiError("UNKNOWN", `The Server returned an unsupported request status: ${String(value)}.`);
  return status;
}

function mapBackendRequest(value: unknown): BorrowingRequest {
  const row = backendRow(value);
  const book = row.book && typeof row.book === "object" ? row.book as BackendRow : null;
  const requestedDurationDays = Number(row.requestedDurationDays ?? row.requested_days);
  if (!Number.isSafeInteger(requestedDurationDays) || requestedDurationDays < 1) {
    throw new ApiError("UNKNOWN", "The Server returned a borrowing request without a valid duration.");
  }
  return {
    id: String(row.id ?? row.requestId ?? row.request_id),
    bookId: String(row.bookId ?? row.book_id ?? book?.id ?? ""),
    bookTitle: String(row.bookTitle ?? book?.title ?? "Unknown title"),
    assignedCopyId: row.assignedCopyId == null && row.copy_id == null
      ? null
      : String(row.assignedCopyId ?? row.copy_id),
    requestedDurationDays,
    status: backendStatus(row.status),
    requestedAt: String(row.requestedAt ?? row.request_date ?? ""),
    approvedAt: row.approvedAt == null && row.reviewed_at == null
      ? null
      : String(row.approvedAt ?? row.reviewed_at),
    pickupDeadline: row.pickupDeadline == null && row.pickup_deadline == null
      ? null
      : String(row.pickupDeadline ?? row.pickup_deadline),
    claimedAt: row.claimedAt == null && row.picked_up_at == null
      ? null
      : String(row.claimedAt ?? row.picked_up_at),
    decisionReason: typeof (row.decisionReason ?? row.remarks) === "string"
      ? String(row.decisionReason ?? row.remarks)
      : null,
  };
}

function positiveIntegerId(value: UUID, label: string): number {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    fail("VALIDATION_ERROR", `${label} must be a positive integer.`, 400);
  }
  return Number(value);
}

function mapBackendLoan(value: unknown): Loan {
  const row = backendRow(value);
  const book = row.book && typeof row.book === "object" ? row.book as BackendRow : null;
  const copy = row.copy && typeof row.copy === "object" ? row.copy as BackendRow : null;
  const statusText = typeof row.status === "string" ? row.status.trim().toUpperCase() : "";
  const status: LoanStatus = statusText === "BORROWED" || statusText === "RESERVED"
    ? "ACTIVE"
    : statusText === "RETURNED" || statusText === "LOST"
      ? statusText
      : (() => { throw new ApiError("UNKNOWN", `The Server returned an unsupported loan status: ${String(row.status)}.`); })();
  return {
    id: String(row.id ?? row.borrowId ?? row.borrow_id),
    bookId: String(row.bookId ?? row.book_id ?? book?.id ?? ""),
    bookTitle: String(row.bookTitle ?? book?.title ?? "Unknown title"),
    copyId: String(row.copyId ?? row.copy_id ?? ""),
    copyBarcode: String(row.copyBarcode ?? row.accessionNo ?? row.accession_no ?? copy?.accessionNo ?? copy?.barcode ?? ""),
    status,
    borrowedAt: String(row.borrowedAt ?? row.borrowDate ?? row.borrow_date ?? ""),
    dueAt: String(row.dueAt ?? row.dueDate ?? row.due_date ?? ""),
    returnedAt: row.returnedAt == null && row.returned_at == null
      ? null
      : String(row.returnedAt ?? row.returned_at),
    renewedCount: Number(row.renewedCount ?? row.renewed_count ?? 0),
  };
}

async function listAllBackendRequests(): Promise<BorrowingRequest[]> {
  const limit = 50;
  const first = backendRow((await apiClient.get("/borrow-requests/mine", { params: { page: 1, limit } })).data);
  const requests = Array.isArray(first.requests) ? first.requests : [];
  const pagination = first.pagination && typeof first.pagination === "object"
    ? first.pagination as BackendRow
    : {};
  const totalPages = Math.max(1, Number(pagination.totalPages ?? 1));
  const rows = [...requests];
  for (let page = 2; page <= totalPages; page += 1) {
    const response = backendRow((await apiClient.get("/borrow-requests/mine", { params: { page, limit } })).data);
    if (Array.isArray(response.requests)) rows.push(...response.requests);
  }
  return rows.map(mapBackendRequest);
}

// Eligibility, copy assignment, auto-approval and the pickup deadline are decided by the BACKEND.
// A request is NOT a loan: a loan exists only after staff confirm the handover.

/** B1 POST /borrowing-requests. Auto-approves when eligible and a copy is available; the copy is held for the pickup period. */
export async function createBorrowingRequest(req: CreateBorrowingRequest): Promise<CreateBorrowingResponse> {
  const bookId = positiveIntegerId(req.bookId, "Book id");
  const response = backendRow((await apiClient.post("/borrow-requests", {
    book_id: bookId,
    requested_days: req.requestedDurationDays,
  })).data);
  if (typeof response.message !== "string") {
    throw new ApiError("UNKNOWN", "The Server created a borrowing request without returning its message.");
  }
  return { ...mapBackendRequest(response.request), message: response.message };
}

/** B2 GET /me/borrowing-requests */
export async function listMyBorrowingRequests(params: { status?: BorrowingRequestStatus } = {}): Promise<BorrowingRequest[]> {
  const rows = await listAllBackendRequests();
  return params.status ? rows.filter((request) => request.status === params.status) : rows;
}

/** B3 POST /borrowing-requests/:id/cancel. Allowed from APPROVED / ON_HOLD (TC-11 baseline). The held copy is released. */
export async function cancelBorrowingRequest(requestId: UUID): Promise<BorrowingRequest> {
  const id = positiveIntegerId(requestId, "Request id");
  await apiClient.post(`/borrow-requests/${id}/cancel`);
  const updated = (await listAllBackendRequests()).find((request) => request.id === String(id));
  if (!updated) throw new ApiError("UNKNOWN", "The Server cancelled the request but it was not present in the refreshed request list.");
  return updated;
}

/** B7 GET /me/loans. Active loans first, nearest due date first. */
export async function listMyLoans(params: { status?: LoanStatus } = {}): Promise<Loan[]> {
  const backendStatusParam = params.status === "ACTIVE" ? "Borrowed" : params.status === "RETURNED" ? "Returned" : params.status === "LOST" ? "Lost" : undefined;
  const response = backendRow((await apiClient.get("/borrowed-books/mine", {
    params: backendStatusParam ? { status: backendStatusParam } : undefined,
  })).data);
  const rows = Array.isArray(response.loans) ? response.loans : [];
  return rows.map(mapBackendLoan).filter((loan) => !params.status || loan.status === params.status);
}

/** B8 GET /me/history: closed loans (RETURNED, LOST), newest first. */
export async function getMyHistory(): Promise<Loan[]> {
  const [returned, lost] = await Promise.all([
    apiClient.get("/borrowed-books/mine", { params: { status: "Returned" } }),
    apiClient.get("/borrowed-books/mine", { params: { status: "Lost" } }),
  ]);
  const rows = [returned.data, lost.data].flatMap((value) => {
    const response = backendRow(value);
    return Array.isArray(response.loans) ? response.loans : [];
  });
  return rows.map(mapBackendLoan);
}

/** Process each title independently through the existing single-copy request and reservation services. */
export async function submitBorrowBatchItem(item: BorrowBatchItemRequest): Promise<BorrowBatchItemResult> {
  const { getBook } = await import("./booksService");
  const bookTitle = (await getBook(item.bookId)).title;
  if (!Number.isInteger(item.requestedQuantity) || item.requestedQuantity < 1 || !Number.isInteger(item.borrowQuantity) || item.borrowQuantity < 0 || item.borrowQuantity > item.requestedQuantity) {
    fail("VALIDATION_ERROR", "Choose a valid quantity before submitting.", 422);
  }
  const requests: BorrowingRequest[] = [];
  const messages: string[] = [];
  let reservationCreated = false;
  for (let index = 0; index < item.borrowQuantity; index += 1) {
    try {
      requests.push(await createBorrowingRequest({
        bookId: item.bookId,
        requestedDurationDays: item.requestedDurationDays,
      }));
    } catch (error) {
      messages.push(describeError(error));
      break;
    }
  }
  const remainder = item.requestedQuantity - requests.length;
  if (remainder > 0 && item.reserveRemainder) {
    try {
      await createReservation({ bookId: item.bookId, requestedDurationDays: item.requestedDurationDays });
      reservationCreated = true;
    } catch (error) {
      messages.push(describeError(error));
    }
  }
  const unfulfilledQuantity = Math.max(0, item.requestedQuantity - requests.length - (reservationCreated ? 1 : 0));
  if (remainder > 0 && !item.reserveRemainder) messages.push(`${remainder} requested ${remainder === 1 ? "copy was" : "copies were"} not requested or reserved.`);
  if (reservationCreated && remainder > 1) messages.push("The Server reservation workflow queues one copy per title; additional copies in the remainder are not represented.");
  if (item.borrowQuantity === 0 && !reservationCreated) messages.push("No borrowing request or reservation was submitted.");
  return {
    bookId: item.bookId,
    bookTitle,
    requestedQuantity: item.requestedQuantity,
    requestedDurationDays: item.requestedDurationDays,
    requests,
    reservationCreated,
    unfulfilledQuantity,
    messages,
  };
}