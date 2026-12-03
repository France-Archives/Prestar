import type {
  AccountStatus,
  BookCopyStatus,
  BookToRelease,
  ClaimRequest,
  HandoverAttempt,
  HoldHandoverRequest,
  Loan,
  LoanStatus,
  MarkLostRequest,
  PenaltyCheck,
  RejectHandoverRequest,
  ReturnRequest,
  ReturnResult,
  StaffBorrowingRequest,
  StaffFine,
  StaffLoan,
  BorrowingRequestStatus,
  UUID,
} from "@/types";
import { COPY_CONDITIONS } from "@/types";
import { apiClient, apiGet } from "@/services/apiClient";
import { ApiError, fail } from "@/utils/errors";
import { overdueDays } from "@/utils/formatDate";

type BackendRow = Record<string, unknown>;

function backendRow(value: unknown): BackendRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid staff-operation response.");
  }
  return value as BackendRow;
}

function positiveIntegerId(value: UUID, label: string): number {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    fail("VALIDATION_ERROR", `${label} must be a positive integer.`, 400);
  }
  return Number(value);
}

function requestStatus(value: unknown): BorrowingRequestStatus {
  const normalized = typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
  const values: Record<string, BorrowingRequestStatus> = {
    PENDING: "PENDING",
    APPROVED: "APPROVED",
    ON_HOLD: "ON_HOLD",
    REJECTED: "RELEASE_REJECTED",
    FULFILLED: "CLAIMED",
    CLAIMED: "CLAIMED",
    CANCELLED: "CANCELLED",
    EXPIRED: "EXPIRED",
  };
  const status = values[normalized];
  if (!status) throw new ApiError("UNKNOWN", `The Server returned an unsupported request status: ${String(value)}.`);
  return status;
}

async function fetchPaginatedRows(url: string, params: Record<string, unknown>, property: string): Promise<BackendRow[]> {
  const limit = 50;
  const first = backendRow((await apiClient.get<unknown>(url, { params: { ...params, page: 1, limit } })).data);
  const rows = Array.isArray(first[property]) ? [...first[property] as unknown[]] : [];
  const pagination = first.pagination && typeof first.pagination === "object"
    ? first.pagination as BackendRow
    : {};
  const totalPages = Math.max(1, Number(pagination.totalPages ?? 1));
  for (let page = 2; page <= totalPages; page += 1) {
    const response = backendRow((await apiClient.get<unknown>(url, { params: { ...params, page, limit } })).data);
    if (Array.isArray(response[property])) rows.push(...response[property] as unknown[]);
  }
  return rows.map(backendRow);
}

function mapStaffLoan(value: unknown): StaffLoan {
  const row = backendRow(value);
  const student = row.student && typeof row.student === "object" ? row.student as BackendRow : {};
  const book = row.book && typeof row.book === "object" ? row.book as BackendRow : {};
  const copy = row.copy && typeof row.copy === "object" ? row.copy as BackendRow : {};
  const name = String(student.name ?? "").trim().split(/\s+/);
  const statusValue = typeof row.status === "string" ? row.status.trim().toUpperCase() : "";
  const status: LoanStatus = statusValue === "BORROWED"
    ? "ACTIVE"
    : statusValue === "RETURNED" || statusValue === "LOST"
      ? statusValue
      : (() => { throw new ApiError("UNKNOWN", `The Server returned an unsupported loan status: ${String(row.status)}.`); })();
  const dueAt = String(row.dueAt ?? row.dueDate ?? row.due_date ?? "");
  const borrowedAt = String(row.borrowedAt ?? row.borrowDate ?? row.borrow_date ?? "");
  return {
    id: String(row.id ?? row.borrowId ?? row.borrow_id),
    bookId: String(row.bookId ?? row.book_id ?? book.id ?? book.book_id ?? ""),
    bookTitle: String(row.bookTitle ?? book.title ?? "Unknown title"),
    copyId: String(row.copyId ?? row.copy_id ?? copy.id ?? copy.copy_id ?? ""),
    copyBarcode: String(row.copyBarcode ?? copy.accessionNo ?? copy.accession_no ?? ""),
    status,
    borrowedAt,
    dueAt,
    returnedAt: row.returnedAt == null && row.returned_at == null ? null : String(row.returnedAt ?? row.returned_at),
    renewedCount: Number(row.renewedCount ?? row.renewed_count ?? 0),
    student: {
      id: String(student.id ?? student.userId ?? student.user_id ?? ""),
      studentNumber: String(student.studentNumber ?? student.student_number ?? ""),
      firstName: String(student.firstName ?? name[0] ?? ""),
      lastName: String(student.lastName ?? name.slice(1).join(" ")),
    },
    overdueDays: status === "ACTIVE" && dueAt ? overdueDays(dueAt) : 0,
  };
}

function mapStaffRequest(value: unknown, loan?: BackendRow): StaffBorrowingRequest {
  const row = backendRow(value);
  const student = row.student && typeof row.student === "object" ? row.student as BackendRow : {};
  const book = row.book && typeof row.book === "object" ? row.book as BackendRow : {};
  const copy = loan?.copy && typeof loan.copy === "object" ? loan.copy as BackendRow : {};
  const name = String(student.name ?? "").trim().split(/\s+/);
  const status = requestStatus(row.status);
  return {
    id: String(row.id ?? row.requestId ?? row.request_id),
    bookId: String(row.bookId ?? row.book_id ?? book.id ?? ""),
    bookTitle: String(row.bookTitle ?? book.title ?? "Unknown title"),
    assignedCopyId: loan ? String(loan.copyId ?? loan.copy_id ?? copy.id ?? copy.copy_id ?? "") : null,
    requestedDurationDays: Number(row.requestedDurationDays ?? row.requested_days ?? 0),
    status,
    requestedAt: String(row.requestedAt ?? row.request_date ?? ""),
    approvedAt: row.approvedAt == null && row.reviewedAt == null && row.reviewed_at == null
      ? null
      : String(row.approvedAt ?? row.reviewedAt ?? row.reviewed_at),
    pickupDeadline: row.pickupDeadline == null && row.pickup_deadline == null
      ? null
      : String(row.pickupDeadline ?? row.pickup_deadline),
    claimedAt: null,
    decisionReason: typeof (row.decisionReason ?? row.remarks) === "string" ? String(row.decisionReason ?? row.remarks) : null,
    student: {
      id: String(student.id ?? student.userId ?? student.user_id ?? ""),
      studentNumber: String(student.studentNumber ?? student.student_number ?? ""),
      firstName: String(student.firstName ?? name[0] ?? ""),
      lastName: String(student.lastName ?? name.slice(1).join(" ")),
    },
    copy: loan
      ? {
          id: String(loan.copyId ?? loan.copy_id ?? copy.id ?? copy.copy_id ?? ""),
          barcode: String(copy.accessionNo ?? copy.accession_no ?? copy.barcode ?? ""),
        }
      : null,
  };
}

async function reservedStaffLoans(): Promise<BackendRow[]> {
  return fetchPaginatedRows("/borrowed-books", { status: "Reserved" }, "loans");
}

function toReleaseItem(request: StaffBorrowingRequest): BookToRelease {
  const rawCopy = request.copy;
  if (!rawCopy) throw new ApiError("UNKNOWN", "The Server did not return the reserved copy for an approved request.");
  return {
    requestId: request.id,
    reservationId: null,
    student: request.student,
    book: { id: request.bookId, title: request.bookTitle },
    copy: {
      ...rawCopy,
      shelfLocation: null,
      section: null,
      shelfCode: null,
      levelOrRow: null,
      locationNotes: null,
    },
    requestedDurationDays: request.requestedDurationDays || null,
    approvedAt: request.approvedAt,
    pickupDeadline: request.pickupDeadline,
    status: "APPROVED",
  };
}

function mapPickupCheck(value: unknown, studentId: UUID): PenaltyCheck {
  const row = backendRow(value);
  const verification = row.verification && typeof row.verification === "object"
    ? row.verification as BackendRow
    : {};
  const penalties = row.penalties && typeof row.penalties === "object"
    ? row.penalties as BackendRow
    : {};
  const reasons = Array.isArray(row.reasons) ? row.reasons : [];
  const fines = Array.isArray(penalties.list) ? penalties.list : [];
  return {
    studentId,
    checkedAt: null,
    eligible: row.can_release === true,
    accountStatus: null,
    emailVerified: null,
    corStatus: verification.status
      ? String(verification.status).trim().toUpperCase().replace(/[\s-]+/g, "_") as PenaltyCheck["corStatus"]
      : null,
    activeCommitmentCount: null,
    reasons: reasons.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const reason = value as BackendRow;
      return [{ code: String(reason.code ?? "RESTRICTION"), message: String(reason.message ?? "") }];
    }),
    overdueLoans: [],
    unpaidFines: fines.map((value) => {
      const fine = backendRow(value);
      return {
        fineId: String(fine.penalty_id ?? fine.id ?? ""),
        fineType: String(fine.penalty_type ?? fine.fineType ?? "Unknown"),
        amount: Number(fine.amount ?? 0),
        paidAmount: Number(fine.amount_paid ?? fine.paidAmount ?? 0),
        balance: Number(fine.balance ?? 0),
      };
    }),
  };
}

function matches(search: string | undefined, ...fields: (string | null | undefined)[]): boolean {
  if (!search?.trim()) return true;
  const q = search.trim().toLowerCase();
  return fields.some((f) => f?.toLowerCase().includes(q));
}

// ---------- Books to Release and handover ----------

/** H1 GET /staff/books-to-release: APPROVED and ON_HOLD requests, earliest pickup deadline first. */
export async function listBooksToRelease(params: { search?: string } = {}): Promise<BookToRelease[]> {
  return apiGet<BookToRelease[]>("/staff/books-to-release", params);
}

export interface HandoverDetails {
  item: BookToRelease | null;
  request: StaffBorrowingRequest;
  attempts: HandoverAttempt[];
  attemptsAvailable: boolean;
}

/** Composed from H1 + P8 + handover_attempts for the handover details page. */
export async function getHandoverDetails(requestId: UUID): Promise<HandoverDetails> {
  positiveIntegerId(requestId, "Request id");
  const list = await listBooksToRelease();
  const item = list.find((b) => b.requestId === requestId) ?? null;
  if (item) {
    return {
      item,
      request: {
        id: item.requestId,
        bookId: item.book.id,
        bookTitle: item.book.title,
        assignedCopyId: item.copy.id,
        requestedDurationDays: item.requestedDurationDays ?? 0,
        status: item.status === "OFFERED" ? "APPROVED" : item.status,
        requestedAt: item.approvedAt ?? "",
        approvedAt: item.approvedAt,
        pickupDeadline: item.pickupDeadline,
        claimedAt: null,
        decisionReason: null,
        student: item.student,
        copy: item.copy,
      },
      attempts: [],
      attemptsAvailable: false,
    };
  }
  const request = (await listStaffBorrowingRequests()).find((r) => r.id === requestId);
  if (!request) fail("NOT_FOUND", "We could not find an approved request awaiting handover.");
  const awaiting = request.status === "APPROVED";
  return {
    item: awaiting && request.copy ? toReleaseItem(request) : null,
    request,
    attempts: [],
    attemptsAvailable: false,
  };
}

/** H2 POST /staff/borrowing-requests/:id/check-eligibility ("Check Penalties"). Live check. */
export async function checkHandoverEligibility(requestId: UUID): Promise<PenaltyCheck> {
  const id = positiveIntegerId(requestId, "Request id");
  try {
    const check = (await apiClient.get<unknown>(`/borrow-requests/${id}/pickup-check`)).data;
    return mapPickupCheck(check, String(id));
  } catch {
    const request = (await listStaffBorrowingRequests({ status: "APPROVED" }))
      .find((item) => item.id === String(id));
    if (!request) fail("NOT_FOUND", "We could not find an approved request awaiting handover.");
    const loans = await reservedStaffLoans();
    const reserved = loans.find((loan) => String(loan.requestId ?? loan.request_id) === String(id));
    if (!reserved) fail("NOT_FOUND", "The reserved borrowing record was not found.");
    const borrowId = positiveIntegerId(String(reserved.borrowId ?? reserved.borrow_id ?? reserved.id), "Borrow id");
    const check = (await apiClient.get<unknown>(`/borrowed-books/${borrowId}/pickup-check`)).data;
    return mapPickupCheck(check, request.student.id);
  }
}

/** H3 POST /staff/borrowing-requests/:id/hold — BLOCKED: placing requests on hold is not supported by backend schema. */
export async function holdHandover(_requestId: UUID, _req: HoldHandoverRequest): Promise<StaffBorrowingRequest> {
  throw new ApiError("UNSUPPORTED_OPERATION", "Placing handovers on hold is not supported by the backend.", 501);
}

/** H4 POST /staff/borrowing-requests/:id/reject-handover. The release cannot proceed. Reason required. */
export async function rejectHandover(requestId: UUID, req: RejectHandoverRequest): Promise<StaffBorrowingRequest> {
  const id = positiveIntegerId(requestId, "Request id");
  const request = (await listStaffBorrowingRequests({ status: "APPROVED" }))
    .find((item) => item.id === String(id));
  if (!request) fail("NOT_FOUND", "We could not find an approved request awaiting handover.");
  const response = backendRow((await apiClient.post<unknown>(`/borrow-requests/${id}/reject-handover`, {
    reason_code: req.reasonCode,
    ...(req.notes?.trim() ? { remarks: req.notes.trim() } : {}),
  })).data);
  return {
    ...request,
    status: requestStatus(response.status ?? "Rejected"),
    decisionReason: String(response.remarks ?? req.notes ?? req.reasonCode),
  };
}

/** H5 POST /staff/borrowing-requests/:id/claim ("Confirm Handover"). The ONLY place a loan is created from a request. */
export async function claimHandover(requestId: UUID, req: ClaimRequest): Promise<Loan> {
  const id = positiveIntegerId(requestId, "Request id");
  const request = (await listStaffBorrowingRequests({ status: "APPROVED" }))
    .find((item) => item.id === String(id));
  if (!request?.copy) fail("NOT_FOUND", "The approved request or its assigned copy was not found.");
  const response = backendRow((await apiClient.post<unknown>(`/borrow-requests/${id}/confirm-handover`, {
    copy_barcode: req.copyBarcode,
  })).data);
  return {
    id: String(response.id ?? response.borrowId ?? response.borrow_id),
    bookId: request.bookId,
    bookTitle: request.bookTitle,
    copyId: request.copy.id,
    copyBarcode: request.copy.barcode,
    status: "ACTIVE",
    borrowedAt: String(response.borrowDate ?? response.borrowedAt ?? ""),
    dueAt: String(response.dueAt ?? response.dueDate ?? ""),
    returnedAt: null,
    renewedCount: 0,
  };
}

// ---------- all requests, cancel, expire ----------

/** P8 GET /staff/borrowing-requests: all requests including non-APPROVED. */
export async function listStaffBorrowingRequests(params: { status?: BorrowingRequestStatus; search?: string } = {}): Promise<StaffBorrowingRequest[]> {
  const statusMap: Partial<Record<BorrowingRequestStatus, string>> = {
    PENDING: "Pending",
    APPROVED: "Approved",
    RELEASE_REJECTED: "Rejected",
    CLAIMED: "Fulfilled",
    CANCELLED: "Cancelled",
    EXPIRED: "Expired",
  };
  const statuses = params.status && statusMap[params.status]
    ? [statusMap[params.status]!]
    : ["Pending", "Approved", "Rejected", "Cancelled", "Fulfilled", "Expired"];
  const rowGroups = await Promise.all(statuses.map((status) =>
    fetchPaginatedRows("/borrow-requests", { status }, "requests"),
  ));
  const rows = rowGroups.flat();
  const reserved = statuses.includes("Approved") ? await reservedStaffLoans() : [];
  const loansByRequest = new Map(reserved.map((loan) => [
    String(loan.requestId ?? loan.request_id),
    loan,
  ]));
  return rows
    .map((row) => mapStaffRequest(row, loansByRequest.get(String(row.id ?? row.request_id))))
    .filter((request) => !params.search || matches(
      params.search,
      request.bookTitle,
      request.student.firstName,
      request.student.lastName,
      request.student.studentNumber,
      request.copy?.barcode,
    ))
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

/** POST /borrow-requests/:id/review. The Server accepts review decisions for pending requests. */
export async function reviewBorrowingRequest(
  requestId: UUID,
  decision: "approve" | "reject",
  remarks = "",
): Promise<void> {
  const id = positiveIntegerId(requestId, "Request id");
  if (decision === "reject" && !remarks.trim()) {
    fail("VALIDATION_ERROR", "A reason is required to reject a request.", 422);
  }
  await apiClient.post(`/borrow-requests/${id}/review`, {
    decision,
    ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
  });
}

/** P9 POST /staff/borrowing-requests/:id/cancel — BLOCKED: staff cancellation not supported; use Reject Handover. */
export async function cancelBorrowingRequestAsStaff(_requestId: UUID, _reason: string): Promise<StaffBorrowingRequest> {
  throw new ApiError("UNSUPPORTED_OPERATION", "Staff request cancellation is not supported; use Reject Handover instead.", 501);
}

/** P16 POST /staff/borrowing-requests/:id/expire — BLOCKED: requests expire automatically based on pickup deadline. */
export async function expireBorrowingRequest(_requestId: UUID): Promise<StaffBorrowingRequest> {
  throw new ApiError("UNSUPPORTED_OPERATION", "Expiring requests manually is not supported; requests expire automatically.", 501);
}

// ---------- loans, returns, lost ----------

/** P4 GET /staff/loans */
export async function listStaffLoans(params: { status?: LoanStatus; overdueOnly?: boolean; search?: string } = {}): Promise<StaffLoan[]> {
  const statuses = params.status === "ACTIVE" ? "Borrowed"
    : params.status === "RETURNED" ? "Returned"
      : params.status === "LOST" ? "Lost"
        : "Borrowed,Returned,Lost";
  const rows = await fetchPaginatedRows("/borrowed-books", {
    status: statuses,
    search: params.search?.trim() || undefined,
  }, "loans");
  return rows
    .map(mapStaffLoan)
    .filter((l) => !params.status || l.status === params.status)
    .filter((l) => !params.overdueOnly || l.overdueDays > 0)
    .filter((l) => matches(params.search, l.bookTitle, l.copyBarcode, l.student.firstName, l.student.lastName, l.student.studentNumber))
    .sort((a, b) => (a.status === "ACTIVE" ? 0 : 1) - (b.status === "ACTIVE" ? 0 : 1) || a.dueAt.localeCompare(b.dueAt));
}

/** H6 POST /staff/loans/:loanId/return (wired to POST /borrowed-books/:id/return) */
export async function returnLoan(loanId: UUID, req: ReturnRequest): Promise<ReturnResult> {
  const id = positiveIntegerId(loanId, "Loan id");
  if (!COPY_CONDITIONS.includes(req.condition)) {
    fail("VALIDATION_ERROR", "Choose the condition of the returned copy.", 422);
  }
  const response = backendRow((await apiClient.post<unknown>(`/borrowed-books/${id}/return`, {
    condition: req.condition,
    notes: req.notes?.trim() || null,
    ...(req.fineType ? { fineType: req.fineType } : {}),
  })).data);
  const loanRow = backendRow(response.loan);
  const rawCopyStatus = String(response.copyStatus ?? "AVAILABLE").toUpperCase();
  const copyStatus: BookCopyStatus = (
    rawCopyStatus === "AVAILABLE" || rawCopyStatus === "RESERVED" || rawCopyStatus === "ON_LOAN" ||
    rawCopyStatus === "MAINTENANCE" || rawCopyStatus === "LOST" || rawCopyStatus === "WITHDRAWN"
  ) ? rawCopyStatus : "AVAILABLE";
  return {
    loan: mapStaffLoan(loanRow),
    copyStatus,
    offeredToReservationId: response.offeredToReservationId ? String(response.offeredToReservationId) : null,
  };
}

/** H7 POST /staff/loans/:loanId/mark-lost (wired to POST /borrowed-books/:id/mark-lost) */
export async function markLoanLost(loanId: UUID, req: MarkLostRequest = {}): Promise<StaffFine> {
  const id = positiveIntegerId(loanId, "Loan id");
  const response = backendRow((await apiClient.post<unknown>(`/borrowed-books/${id}/mark-lost`, {
    notes: req.notes?.trim() || null,
  })).data);
  const penalty = backendRow(response.penalty);
  const loan = backendRow(response.loan);
  const student = backendRow(loan.student);
  const book = backendRow(loan.book);
  return {
    id: String(penalty.id ?? penalty.penaltyId ?? id),
    penaltyId: String(penalty.id ?? penalty.penaltyId ?? id),
    loanId: String(id),
    borrowId: String(id),
    returnId: null,
    fineType: String(penalty.fineType ?? "Lost Book"),
    fineTypeLabel: "Lost book",
    amount: Number(penalty.amount ?? 500),
    paidAmount: Number(penalty.paidAmount ?? 0),
    balance: Number(penalty.balance ?? 500),
    status: "UNPAID",
    recordedAt: String(penalty.recordedAt ?? new Date().toISOString()),
    student: {
      id: String(student.id ?? student.userId ?? ""),
      studentNumber: String(student.studentNumber ?? ""),
      firstName: String(student.firstName ?? ""),
      lastName: String(student.lastName ?? ""),
    },
    bookTitle: String(book.title ?? loan.bookTitle ?? "Lost book"),
    book: {
      id: String(book.id ?? loan.bookId ?? ""),
      title: String(book.title ?? loan.bookTitle ?? "Lost book"),
      isbn: book.isbn ? String(book.isbn) : null,
    },
    notes: req.notes?.trim() || null,
    waivedAt: null,
    waivedBy: null,
    waiveRemarks: null,
  };
}

// ---------- students ----------

/** F3 GET /staff/students/:studentId/penalty-check */
export async function getPenaltyCheck(studentId: UUID): Promise<PenaltyCheck> {
  const response = await apiGet<PenaltyCheck>(`/staff/students/${encodeURIComponent(studentId)}/penalty-check`);
  return response;
}

export interface StaffStudentRow {
  id: UUID;
  studentNumber: string;
  firstName: string;
  lastName: string;
  program: string | null;
  email: string;
  accountStatus: AccountStatus;
}

/** P12 GET /staff/students: student lookup for staff. */
export async function listStudents(params: { search?: string } = {}): Promise<StaffStudentRow[]> {
  const rows = await apiGet<StaffStudentRow[]>("/staff/students", { search: params.search });
  return rows;
}