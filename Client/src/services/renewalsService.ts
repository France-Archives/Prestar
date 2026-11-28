import type { CreateRenewalRequest, RenewalView, StaffRenewalView } from "@/types";
import { apiClient } from "@/services/apiClient";
import { ApiError } from "@/utils/errors";

type BackendRow = Record<string, unknown>;

function backendRow(value: unknown): BackendRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid renewal response.");
  }
  return value as BackendRow;
}

function rowsFromResponse(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const rows = (value as Record<string, unknown>).data;
    if (Array.isArray(rows)) return rows;
  }
  throw new ApiError("UNKNOWN", "The Server returned an invalid renewal list.");
}

function renewalStatus(value: unknown): "APPROVED" | "REJECTED" | "PENDING" | "CANCELLED" {
  const normalized = typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
  if (normalized === "APPROVED" || normalized === "REJECTED" || normalized === "PENDING" || normalized === "CANCELLED") {
    return normalized;
  }
  throw new ApiError("UNKNOWN", `The Server returned an unsupported renewal status: ${String(value)}.`);
}

function requiredString(row: BackendRow, camel: string, snake: string, label: string): string {
  const value = row[camel] ?? row[snake];
  if (typeof value !== "string" && typeof value !== "number") {
    throw new ApiError("UNKNOWN", `The Server returned a renewal without ${label}.`);
  }
  return String(value);
}

function optionalDate(row: BackendRow, camel: string, snake: string): string | null {
  const value = row[camel] ?? row[snake];
  return value == null ? null : String(value);
}

function mapRenewal(value: unknown): RenewalView {
  const row = backendRow(value);
  const duration = Number(row.requestedDurationDays ?? row.requested_duration_days);
  if (!Number.isSafeInteger(duration) || duration < 1) {
    throw new ApiError("UNKNOWN", "The Server returned a renewal with an invalid requested duration.");
  }
  return {
    id: requiredString(row, "id", "renewal_id", "an ID"),
    loanId: requiredString(row, "loanId", "borrow_id", "a loan ID"),
    bookTitle: requiredString(row, "bookTitle", "book_title", "a book title"),
    requestedDurationDays: duration,
    status: renewalStatus(row.status ?? row.renewal_status),
    requestedAt: requiredString(row, "requestedAt", "requested_at", "a request date"),
    approvedAt: optionalDate(row, "approvedAt", "approved_at") ?? optionalDate(row, "approvedAt", "reviewed_at"),
    oldDueAt: optionalDate(row, "oldDueAt", "old_due_date"),
    newDueAt: optionalDate(row, "newDueAt", "new_due_date"),
    decisionReason: typeof (row.decisionReason ?? row.decision_reason ?? row.remarks) === "string"
      ? String(row.decisionReason ?? row.decision_reason ?? row.remarks)
      : null,
  };
}

function mapStaffRenewal(value: unknown): StaffRenewalView {
  const row = backendRow(value);
  const student = backendRow(row.student);
  return {
    ...mapRenewal(row),
    student: {
      id: requiredString(student, "id", "student_id", "a student ID"),
      studentNumber: requiredString(student, "studentNumber", "student_number", "a student number"),
      firstName: requiredString(student, "firstName", "first_name", "a student first name"),
      lastName: requiredString(student, "lastName", "last_name", "a student last name"),
    },
  };
}

/** The Server automatically approves or rejects a renewal and returns that decision. */
export async function createRenewal(loanId: string, req: CreateRenewalRequest): Promise<RenewalView> {
  const response = (await apiClient.post<unknown>(`/borrowed-books/${encodeURIComponent(loanId)}/renew`, {
    requestedDurationDays: req.requestedDurationDays,
  })).data;
  return mapRenewal(response);
}

/** List the current student's renewal history. */
export async function listMyRenewals(): Promise<RenewalView[]> {
  const response = (await apiClient.get<unknown>("/renewals/mine")).data;
  return rowsFromResponse(response).map(mapRenewal);
}

/** List renewal history for a loan owned by the student or accessible by staff. */
export async function listLoanRenewals(loanId: string): Promise<RenewalView[]> {
  const response = (await apiClient.get<unknown>(`/renewals/loan/${encodeURIComponent(loanId)}`)).data;
  return rowsFromResponse(response).map(mapRenewal);
}

/** List renewal history for staff, optionally filtered by the Server's search query. */
export async function listStaffRenewals(params: { search?: string } = {}): Promise<StaffRenewalView[]> {
  const response = (await apiClient.get<unknown>("/renewals", {
    params: params.search?.trim() ? { search: params.search.trim() } : undefined,
  })).data;
  return rowsFromResponse(response).map(mapStaffRenewal);
}
