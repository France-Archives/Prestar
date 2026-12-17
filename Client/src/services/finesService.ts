import type {
  FineStatus,
  OnlinePaymentInfo,
  Paginated,
  RecordFinePaymentRequest,
  StaffFine,
  StaffPayment,
  UUID,
  WaiveFineRequest,
} from "@/types";
import { ApiError, fail, toApiError } from "@/utils/errors";
import { apiClient } from "@/services/apiClient";

export interface FineListParams {
  status?: FineStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

interface ServerPage {
  data?: unknown;
  total?: unknown;
  page?: unknown;
  limit?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function idString(value: unknown, label: string): UUID {
  if ((typeof value !== "string" && typeof value !== "number") || !String(value).trim()) {
    throw new ApiError("UNKNOWN", `The Server returned a fine without a valid ${label}.`);
  }
  return String(value);
}

function amountNumber(value: unknown, label: string): number {
  const amount = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(amount) || amount < 0) throw new ApiError("UNKNOWN", `The Server returned an invalid ${label}.`);
  return amount;
}

function mapServerFine(value: unknown): StaffFine {
  if (!isRecord(value)) throw new ApiError("UNKNOWN", "The Server returned an invalid fine.");
  const student = value.student;
  const book = value.book;
  if (!isRecord(student) || !isRecord(book)) throw new ApiError("UNKNOWN", "The Server returned a fine without student or book details.");
  const fineType = value.fineType;
  const fineTypeLabel = value.fineTypeLabel;
  const status = value.status;
  if (typeof fineType !== "string" || typeof fineTypeLabel !== "string"
    || (status !== "Unpaid" && status !== "Paid" && status !== "Waived")) {
    throw new ApiError("UNKNOWN", "The Server returned a fine with invalid type or status.");
  }
  const firstName = student.firstName;
  const lastName = student.lastName;
  const studentNumber = student.studentNumber;
  const bookTitle = typeof book.title === "string" ? book.title : value.bookTitle;
  if (typeof firstName !== "string" || typeof lastName !== "string"
    || typeof studentNumber !== "string" || typeof bookTitle !== "string") {
    throw new ApiError("UNKNOWN", "The Server returned incomplete fine details.");
  }
  const amount = amountNumber(value.amount, "fine amount");
  const paidAmount = amountNumber(value.paidAmount, "paid amount");
  const balance = amountNumber(value.balance, "fine balance");
  if (typeof value.recordedAt !== "string") throw new ApiError("UNKNOWN", "The Server returned a fine without a recording date.");
  const typeMap: Record<string, FineStatus> = {
    Unpaid: "UNPAID",
    Paid: "PAID",
    Waived: "WAIVED",
  };
  return {
    id: idString(value.id ?? value.penaltyId, "ID"),
    penaltyId: idString(value.penaltyId ?? value.id, "penalty ID"),
    loanId: value.borrowId === undefined || value.borrowId === null ? null : String(value.borrowId),
    borrowId: value.borrowId === undefined || value.borrowId === null ? null : String(value.borrowId),
    returnId: value.returnId === undefined || value.returnId === null ? null : String(value.returnId),
    fineType,
    fineTypeLabel,
    amount,
    paidAmount,
    balance,
    status: typeMap[status],
    recordedAt: value.recordedAt,
    student: {
      id: idString(student.id ?? student.userId, "student ID"),
      userId: student.userId === undefined ? undefined : String(student.userId),
      studentNumber,
      firstName,
      lastName,
      email: typeof student.email === "string" ? student.email : undefined,
    },
    bookTitle,
    book: {
      id: idString(book.id, "book ID"),
      title: bookTitle,
      isbn: typeof book.isbn === "string" ? book.isbn : null,
    },
    notes: typeof value.reason === "string" ? value.reason : null,
    waivedAt: typeof value.waivedAt === "string" ? value.waivedAt : null,
    waivedBy: value.waivedBy === undefined || value.waivedBy === null ? null : String(value.waivedBy),
    waiveRemarks: typeof value.waiveRemarks === "string" ? value.waiveRemarks : null,
    paymentMethod: value.paymentMethod === "Cash" || value.paymentMethod === "Online" ? value.paymentMethod : null,
    onlinePending: value.onlinePending === true,
    ...(typeof value.onlineFee === "number" ? { onlineFee: value.onlineFee } : {}),
    ...(typeof value.onlineTotal === "number" ? { onlineTotal: value.onlineTotal } : {}),    ...(typeof value.receiptNo === "string" ? { receiptNo: value.receiptNo } : {}),
    ...(typeof value.paidFee === "number" ? { paidFee: value.paidFee } : {}),
    ...(typeof value.paidAt === "string" ? { paidAt: value.paidAt } : {}),
  };
}

function pageMeta(value: ServerPage): { page: number; pageSize: number; total: number } {
  const page = value.page;
  const pageSize = value.limit;
  const total = value.total;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1
    || typeof pageSize !== "number" || !Number.isSafeInteger(pageSize) || pageSize < 1
    || typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) {
    throw new ApiError("UNKNOWN", "The Server returned invalid pagination details.");
  }
  if (pageSize > 100) throw new ApiError("UNKNOWN", "The Server returned an invalid page size.");
  return { page, pageSize, total };
}

function assertPageParams(page: number, pageSize: number, max = 100): void {
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > max) {
    fail("VALIDATION_ERROR", `Page must be positive and page size must be from 1 to ${max}.`, 400);
  }
}

async function getLivePage<T>(url: string, params: Record<string, unknown>, map: (row: unknown) => T): Promise<Paginated<T> & { summary?: unknown }> {
  try {
    const response = (await apiClient.get<ServerPage>(url, { params })).data;
    if (!isRecord(response) || !Array.isArray(response.data)) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid list.");
    }
    return {
      data: response.data.map(map),
      meta: pageMeta(response),
      summary: response.summary,
    };
  } catch (error) {
    throw toApiError(error);
  }
}

function apiFineStatus(status?: FineStatus): string | undefined {
  if (status === "UNPAID") return "Unpaid";
  if (status === "PAID") return "Paid";
  if (status === "WAIVED") return "Waived";
  return undefined;
}

export async function listFinesPage(params: FineListParams = {}): Promise<Paginated<StaffFine>> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 50;
  assertPageParams(page, pageSize);
  return getLivePage("/fines", {
    ...(apiFineStatus(params.status) ? { status: apiFineStatus(params.status) } : {}),
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
    page,
    limit: pageSize,
  }, mapServerFine);
}

/** List endpoint retained for existing consumers. */
export async function listFines(params: FineListParams = {}): Promise<StaffFine[]> {
  return (await listFinesPage(params)).data;
}

/** Student's own penalties and total outstanding balance. */
export async function getMyPenalties(): Promise<{ fines: StaffFine[]; totalBalance: number; message: string; onlinePayment: OnlinePaymentInfo }> {
  try {
    const response = (await apiClient.get<unknown>("/me/penalties")).data;
    if (!isRecord(response) || !Array.isArray(response.data) || typeof response.totalBalance !== "number"
      || !Number.isFinite(response.totalBalance) || response.totalBalance < 0 || typeof response.message !== "string") {
      throw new ApiError("UNKNOWN", "The Server returned invalid student penalty details.");
    }
    return {
      fines: response.data.map(mapServerFine),
      totalBalance: response.totalBalance,
      message: response.message,
      onlinePayment: mapOnlinePayment(response.onlinePayment),
    };
  } catch (error) {
    throw toApiError(error);
  }
}

// Missing or malformed (older server) means online payment is off.
function mapOnlinePayment(value: unknown): OnlinePaymentInfo {
  if (!isRecord(value) || value.enabled !== true) return { enabled: false, feePercent: 0, feeFixed: 0 };
  return {
    enabled: true,
    feePercent: typeof value.feePercent === "number" ? value.feePercent : 0,
    feeFixed: typeof value.feeFixed === "number" ? value.feeFixed : 0,
  };
}

/** Starts an online checkout for one of the student's fines. Only an https:// checkout link is accepted. */
export async function payOnline(fineId: UUID): Promise<{ checkoutUrl: string; total: number }> {
  try {
    const response = (await apiClient.post<unknown>(`/fines/${encodeURIComponent(fineId)}/pay-online`)).data;
    if (!isRecord(response) || typeof response.checkoutUrl !== "string" || !response.checkoutUrl.startsWith("https://")) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid payment link.");
    }
    return { checkoutUrl: response.checkoutUrl, total: amountNumber(response.total, "payment total") };
  } catch (error) {
    throw toApiError(error);
  }
}

export async function recordPayment(fineId: UUID, req: RecordFinePaymentRequest): Promise<StaffFine | void> {
  try {
    const receiptNo = req.receiptNo?.trim() || req.referenceNumber?.trim();
    const response = (await apiClient.post<unknown>(`/fines/${fineId}/payments`, {
      amount: req.amount,
      receiptNo,
      ...(req.remarks?.trim() ? { remarks: req.remarks.trim() } : {}),
    })).data;
    if (!isRecord(response) || typeof response.message !== "string"
      || !isRecord(response.payment) || !isRecord(response.fine)) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid payment result.");
    }
    idString(response.payment.id ?? response.payment.paymentId, "payment ID");
    amountNumber(response.payment.amount, "payment amount");
    idString(response.fine.id, "fine ID");
    if (typeof (response.payment.receiptNo ?? response.payment.referenceNumber) !== "string"
      || typeof response.payment.paidAt !== "string"
      || response.payment.paymentMethod !== "Cash"
      || response.fine.status !== "Paid") {
      throw new ApiError("UNKNOWN", "The Server returned an incomplete payment result.");
    }
    amountNumber(response.fine.balance, "fine balance");
    amountNumber(response.fine.paidAmount, "paid amount");
    return;
  } catch (error) {
    throw toApiError(error);
  }
}

function mapServerPayment(value: unknown): StaffPayment {
  if (!isRecord(value) || !isRecord(value.student)) throw new ApiError("UNKNOWN", "The Server returned an invalid payment.");
  const student = value.student;
  const id = value.id ?? value.paymentId;
  const fineId = value.fineId ?? value.penaltyId;
  const receiptNo = value.receiptNo ?? value.referenceNumber;
  if (typeof student.firstName !== "string" || typeof student.lastName !== "string"
    || typeof student.studentNumber !== "string" || typeof value.fineType !== "string"
    || typeof value.fineTypeLabel !== "string" || typeof value.bookTitle !== "string"
    || typeof value.paidAt !== "string" || typeof receiptNo !== "string" || typeof value.recordedByName !== "string"
    || (value.paymentStatus !== "Completed" && value.paymentStatus !== "Voided")) {
    throw new ApiError("UNKNOWN", "The Server returned incomplete payment details.");
  }
  return {
    id: idString(id, "payment ID"),
    fineId: idString(fineId, "fine ID"),
    amount: amountNumber(value.amount, "payment amount"),
    paymentMethod: value.paymentMethod === "Online" ? "ONLINE" : "CASH",
    ...(typeof value.feeAmount === "number" ? { feeAmount: value.feeAmount } : {}),
    referenceNumber: receiptNo,
    receiptNo,
    paidAt: value.paidAt,
    recordedByUserId: value.recordedByUserId === null ? null : idString(value.recordedByUserId, "receiver ID"),
    recordedByName: value.recordedByName,
    fineType: value.fineType,
    fineTypeLabel: value.fineTypeLabel,
    bookTitle: value.bookTitle,
    remarks: typeof value.remarks === "string" ? value.remarks : null,
    paymentStatus: value.paymentStatus === "Voided" ? "VOIDED" : "COMPLETED",
    voidedAt: typeof value.voidedAt === "string" ? value.voidedAt : null,
    voidedByName: typeof value.voidedByName === "string" ? value.voidedByName : null,
    voidReason: typeof value.voidReason === "string" ? value.voidReason : null,
    student: {
      id: idString(student.id ?? student.userId, "student ID"),
      studentNumber: student.studentNumber,
      firstName: student.firstName,
      lastName: student.lastName,
    },
  };
}

export interface PaymentGroup { count: number; amount: number }
export interface PaymentSummary { online: PaymentGroup; cash: PaymentGroup; total: PaymentGroup }

function paymentGroup(value: unknown): PaymentGroup {
  if (!isRecord(value) || typeof value.count !== "number" || typeof value.amount !== "number") {
    throw new ApiError("UNKNOWN", "The Server returned an invalid payment summary.");
  }
  return { count: value.count, amount: value.amount };
}

export async function listPaymentsPage(params: { search?: string; method?: "CASH" | "ONLINE"; page?: number; pageSize?: number } = {}): Promise<Paginated<StaffPayment> & { summary: PaymentSummary }> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? 50;
  assertPageParams(page, pageSize);
  const result = await getLivePage("/fines/payments", {
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
    ...(params.method ? { method: params.method } : {}),
    page,
    limit: pageSize,
  }, mapServerPayment);
  const raw = isRecord(result.summary) ? result.summary : {};
  return { data: result.data, meta: result.meta, summary: { online: paymentGroup(raw.online), cash: paymentGroup(raw.cash), total: paymentGroup(raw.total) } };
}

/** Payment history list. */
export async function listPayments(params: { search?: string; page?: number; pageSize?: number } = {}): Promise<StaffPayment[]> {
  return (await listPaymentsPage(params)).data;
}

/** Admin only (FINE_WAIVE): voids a completed payment recorded by mistake; its fine becomes unpaid again. */
export async function voidPayment(paymentId: UUID, reason: string): Promise<StaffPayment> {
  try {
    const response = (await apiClient.post<unknown>(`/fines/payments/${encodeURIComponent(paymentId)}/void`, { reason: reason.trim() })).data;
    if (!isRecord(response) || typeof response.message !== "string" || !isRecord(response.payment)) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid void result.");
    }
    return mapServerPayment(response.payment);
  } catch (error) {
    throw toApiError(error);
  }
}

export async function waiveFine(fineId: UUID, req: WaiveFineRequest): Promise<StaffFine> {
  try {
    const response = (await apiClient.post<unknown>(`/fines/${fineId}/waive`, { reason: req.reason.trim() })).data;
    if (!isRecord(response) || typeof response.message !== "string" || !isRecord(response.fine)) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid waiver result.");
    }
    return mapServerFine(response.fine);
  } catch (error) {
    throw toApiError(error);
  }
}

export async function getUnpaidFineById(fineId: UUID): Promise<StaffFine | null> {
  const first = await listFinesPage({ status: "UNPAID", page: 1, pageSize: 100 });
  const match = first.data.find((fine) => fine.id === fineId);
  if (match || first.data.length >= first.meta.total) return match ?? null;
  for (let page = 2; page <= Math.ceil(first.meta.total / first.meta.pageSize); page += 1) {
    const result = await listFinesPage({ status: "UNPAID", page, pageSize: 100 });
    const found = result.data.find((fine) => fine.id === fineId);
    if (found) return found;
  }
  return null;
}
