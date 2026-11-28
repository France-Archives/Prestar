import type { CreateReservationRequest, Loan, Reservation, ReservationCancellation, ReservationStatus, StaffReservation, UUID } from "@/types";
import { apiClient } from "@/services/apiClient";
import { ApiError, fail } from "@/utils/errors";
import { validateDuration } from "@/utils/validators";

type BackendRow = Record<string, unknown>;

function backendRow(value: unknown): BackendRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid reservation response.");
  }
  return value as BackendRow;
}

function reservationStatus(value: unknown): ReservationStatus {
  const normalized = typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
  const statuses: Record<string, ReservationStatus> = {
    WAITING: "WAITING",
    READY: "OFFERED",
    OFFERED: "OFFERED",
    FULFILLED: "COLLECTED",
    COLLECTED: "COLLECTED",
    EXPIRED: "EXPIRED",
    CANCELLED: "CANCELLED",
  };
  const status = statuses[normalized];
  if (!status) throw new ApiError("UNKNOWN", `The Server returned an unsupported reservation status: ${String(value)}.`);
  return status;
}

function backendDuration(value: unknown): number | null {
  const duration = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(duration) && duration > 0 ? duration : null;
}

function mapBackendReservation(value: unknown, requestedDurationDays?: number): Reservation {
  const row = backendRow(value);
  const book = row.book && typeof row.book === "object" ? row.book as BackendRow : null;
  const remarks = typeof row.remarks === "string" ? row.remarks : "";
  const durationFromRemarks = remarks.match(/requested loan duration:\s*(\d+)\s*days/i)?.[1];
  return {
    id: String(row.id ?? row.reservationId ?? row.reservation_id),
    bookId: String(row.bookId ?? row.book_id ?? book?.book_id ?? ""),
    bookTitle: String(row.bookTitle ?? book?.title ?? "Unknown title"),
    requestedDurationDays: requestedDurationDays ?? backendDuration(row.requestedDurationDays ?? row.requested_days ?? durationFromRemarks),
    status: reservationStatus(row.status),
    reservedAt: String(row.reservedAt ?? row.reservation_date ?? ""),
    pickupDeadline: row.pickupDeadline == null && row.expires_at == null
      ? null
      : String(row.pickupDeadline ?? row.expires_at),
    queuePosition: row.queuePosition == null ? undefined : Number(row.queuePosition),
    offeredCopyId: row.offeredCopyId == null ? null : String(row.offeredCopyId),
  };
}

function positiveIntegerId(value: UUID, label: string): number {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    fail("VALIDATION_ERROR", `${label} must be a positive integer.`, 400);
  }
  return Number(value);
}

function backendStatus(status: ReservationStatus): string {
  const statuses: Record<ReservationStatus, string> = {
    WAITING: "Waiting",
    OFFERED: "Ready",
    COLLECTED: "Fulfilled",
    EXPIRED: "Expired",
    CANCELLED: "Cancelled",
  };
  return statuses[status];
}

function matches(search: string | undefined, ...fields: (string | null | undefined)[]): boolean {
  if (!search?.trim()) return true;
  const q = search.trim().toLowerCase();
  return fields.some((f) => f?.toLowerCase().includes(q));
}

/** B4 POST /reservations. Allowed only when no copy is available (else 409 COPY_AVAILABLE). */
export async function createReservation(req: CreateReservationRequest): Promise<Reservation> {
  const durationError = validateDuration(req.requestedDurationDays);
  if (durationError) fail("INVALID_DURATION", durationError, 422);
  const bookId = positiveIntegerId(req.bookId, "Book id");
  const response = backendRow((await apiClient.post("/reservations", {
    book_id: bookId,
    requested_days: req.requestedDurationDays,
  })).data);
  return mapBackendReservation(response.reservation, req.requestedDurationDays);
}

/** GET /reservations/mine */
export async function listMyReservations(params: { status?: ReservationStatus } = {}): Promise<Reservation[]> {
  const response = backendRow((await (params.status
    ? apiClient.get("/reservations/mine", { params: { status: backendStatus(params.status) } })
    : apiClient.get("/reservations/mine"))).data);
  if (!Array.isArray(response.reservations)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid reservation list.");
  }
  const rows = response.reservations as unknown[];
  const reservations = rows.map((row) => mapBackendReservation(row));
  return params.status ? reservations.filter((reservation) => reservation.status === params.status) : reservations;
}

/** POST /reservations/:id/cancel. The UI offers cancellation only while a reservation is WAITING. */
export async function cancelMyReservation(reservationId: UUID): Promise<ReservationCancellation> {
  const id = positiveIntegerId(reservationId, "Reservation id");
  const response = backendRow((await apiClient.post<unknown>(`/reservations/${id}/cancel`)).data);
  const status = reservationStatus(response.status);
  if (status !== "CANCELLED" || typeof response.message !== "string") {
    throw new ApiError("UNKNOWN", "The Server returned an invalid reservation cancellation response.");
  }
  return {
    message: response.message,
    reservationId: String(response.reservationId ?? response.reservation_id ?? id),
    status,
  };
}

// ---------- staff (Librarian + Admin) ----------

/** GET /reservations for Librarians and Admins. */
export async function listStaffReservations(params: { status?: ReservationStatus; search?: string } = {}): Promise<StaffReservation[]> {
  const response = backendRow((await apiClient.get("/reservations")).data);
  if (!Array.isArray(response.reservations)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid staff reservation list.");
  }
  const rows = response.reservations as unknown[];
  const mapped = rows.map((value): StaffReservation => {
    const row = backendRow(value);
    const student = row.student && typeof row.student === "object" ? row.student as BackendRow : {};
    const book = row.book && typeof row.book === "object" ? row.book as BackendRow : {};
    const reservation = mapBackendReservation(row);
    const name = String(student.name ?? `${student.first_name ?? ""} ${student.last_name ?? ""}`).trim();
    return {
      ...reservation,
      bookId: String(row.bookId ?? row.book_id ?? book.book_id ?? reservation.bookId),
      bookTitle: String(row.bookTitle ?? book.title ?? reservation.bookTitle),
      student: {
        id: String(student.id ?? student.user_id ?? row.user_id ?? ""),
        studentNumber: typeof (student.studentNumber ?? student.student_number) === "string"
          ? String(student.studentNumber ?? student.student_number)
          : null,
        firstName: String(student.firstName ?? student.first_name ?? name.split(" ")[0] ?? ""),
        lastName: String(student.lastName ?? student.last_name ?? name.split(" ").slice(1).join(" ")),
      },
      queuePosition: Number(row.queuePosition ?? 0),
      offeredCopy: null,
    };
  });
  const ordered = [...mapped].sort((a, b) =>
    a.bookId.localeCompare(b.bookId)
    || a.reservedAt.localeCompare(b.reservedAt)
    || Number(a.id) - Number(b.id),
  );
  const positions = new Map<string, number>();
  ordered.forEach((reservation) => {
    if (reservation.status !== "WAITING") return;
    const position = (positions.get(reservation.bookId) ?? 0) + 1;
    positions.set(reservation.bookId, position);
    reservation.queuePosition = position;
  });
  return ordered
    .filter((reservation) => !params.status || reservation.status === params.status)
    .filter((reservation) => !params.search || matches(
      params.search,
      reservation.bookTitle,
      reservation.student.firstName,
      reservation.student.lastName,
      reservation.student.studentNumber,
    ))
    .sort((a, b) => a.bookTitle.localeCompare(b.bookTitle) || a.reservedAt.localeCompare(b.reservedAt));
}

/**
 * BLOCKED: Claiming a reservation is handled by the borrowing-request handover workflow.
 * This function is not available via a dedicated endpoint.
 */
export async function claimReservation(_reservationId: UUID): Promise<Loan> {
  throw new ApiError("UNSUPPORTED_OPERATION", "Claiming a reservation is handled via the borrowing-request handover workflow.", 501);
}