import type {
  AcademicTerm,
  CorSummary,
  CorVerification,
  ReviewCorRejectRequest,
  StaffCorVerification,
  SubmitCorInput,
  UUID,
  VerificationStatus,
} from "@/types";
import { apiClient } from "@/services/apiClient";
import { ApiError } from "@/utils/errors";
import { getStudentDashboard } from "./reportsService";

type BackendRow = Record<string, unknown>;

function backendRow(value: unknown): BackendRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid verification response.");
  }
  return value as BackendRow;
}

function mapBackendTerm(value: unknown): AcademicTerm {
  const row = backendRow(value);
  return {
    id: String(row.id ?? row.term_id),
    name: String(row.name ?? row.term_name ?? ""),
    startDate: String(row.startDate ?? row.start_date ?? ""),
    endDate: String(row.endDate ?? row.end_date ?? ""),
    corDeadline: String(row.corDeadline ?? row.cor_deadline ?? ""),
    status: String(row.status ?? "").trim().toUpperCase() as AcademicTerm["status"],
  };
}

function mapBackendVerification(value: unknown): CorVerification {
  const row = backendRow(value);
  const statusText = typeof row.status === "string" ? row.status.trim().toUpperCase() : "";
  const statusByValue: Record<string, VerificationStatus> = {
    PENDING: "PENDING",
    APPROVED: "APPROVED",
    REJECTED: "REJECTED",
    SUPERSEDED: "SUPERSEDED",
    EXPIRED: "EXPIRED",
  };
  const status = statusByValue[statusText];
  if (!status) throw new ApiError("UNKNOWN", `The Server returned an unsupported verification status: ${String(row.status)}.`);
  return {
    id: String(row.id ?? row.verification_id),
    academicTermId: String(row.academicTermId ?? row.termId ?? row.term_id ?? ""),
    termName: String(row.termName ?? row.term_name ?? ""),
    termStatus: typeof row.termStatus === "string"
      ? (row.termStatus.trim().toUpperCase() as AcademicTerm["status"])
      : null,
    status,
    rejectionReason: typeof (row.rejectionReason ?? row.remarks) === "string"
      ? String(row.rejectionReason ?? row.remarks)
      : null,
    originalFileName: String(row.originalFileName ?? row.original_file_name ?? row.proofFile ?? row.proof_file ?? ""),
    submittedAt: String(row.submittedAt ?? row.submitted_at ?? row.createdAt ?? row.created_at ?? ""),
    reviewedAt: row.reviewedAt == null && row.reviewed_at == null
      ? null
      : String(row.reviewedAt ?? row.reviewed_at),
    effectiveFrom: row.effectiveFrom == null && row.validFrom == null && row.valid_from == null
      ? null
      : String(row.effectiveFrom ?? row.validFrom ?? row.valid_from),
    validUntil: row.validUntil == null && row.valid_until == null
      ? null
      : String(row.validUntil ?? row.valid_until),
  };
}

function mapBackendStaffVerification(value: unknown): StaffCorVerification {
  const row = backendRow(value);
  const student = row.student && typeof row.student === "object" ? row.student as BackendRow : {};
  const reviewer = row.reviewer && typeof row.reviewer === "object" ? row.reviewer as BackendRow : null;
  return {
    ...mapBackendVerification(row),
    student: {
      id: String(student.id ?? ""),
      studentNumber: String(student.studentNumber ?? student.student_number ?? ""),
      name: String(student.name ?? ""),
      email: typeof student.email === "string" ? student.email : null,
      college: typeof student.college === "string" ? student.college : null,
      course: typeof student.course === "string" ? student.course : null,
      yearLevel: student.yearLevel != null ? Number(student.yearLevel) : (student.year_level != null ? Number(student.year_level) : null),
      studentType: typeof student.studentType === "string" ? student.studentType : (typeof student.student_type === "string" ? student.student_type : null),
    },
    reviewer: reviewer ? {
      id: String(reviewer.id ?? reviewer.user_id ?? ""),
      name: String(reviewer.name ?? ""),
      email: typeof reviewer.email === "string" ? reviewer.email : null,
      role: typeof reviewer.role === "string" ? reviewer.role : null,
    } : null,
  };
}

function backendStatus(status: VerificationStatus): string {
  return status === "PENDING" ? "Pending"
    : status === "APPROVED" ? "Approved"
      : status === "REJECTED" ? "Rejected"
        : status === "EXPIRED" ? "Expired"
          : "Superseded";
}

// Live Server submission records the selected filename; it does not receive or store the document bytes.

/** P17 GET /academic-terms: read-only term list for the COR form and banners (any signed-in user). */
export async function listAcademicTerms(): Promise<AcademicTerm[]> {
  const response = (await apiClient.get<unknown>("/academic-terms")).data;
  if (!Array.isArray(response)) throw new ApiError("UNKNOWN", "The Server returned an invalid academic-term list.");
  return response.map(mapBackendTerm);
}

/** S4 GET /me/verifications */
export async function listMyVerifications(): Promise<CorVerification[]> {
  const response = (await apiClient.get<unknown>("/me/verifications")).data;
  if (!Array.isArray(response)) throw new ApiError("UNKNOWN", "The Server returned an invalid verification list.");
  return response.map(mapBackendVerification);
}

/** Display summary for the student dashboard and COR page, composed from S4 + P17. */
export async function getMyCorSummary(): Promise<CorSummary> {
  const [dashboard, verifications, terms] = await Promise.all([
    getStudentDashboard(),
    listMyVerifications(),
    listAcademicTerms(),
  ]);
  const dashboardTerm = dashboard.cor.currentTerm ?? null;
  return {
    status: dashboard.cor.status,
    currentTerm: dashboardTerm ? terms.find((term) => term.id === dashboardTerm.id) ?? null : null,
    latest: verifications[0] ?? null,
  };
}

/** S5 POST /me/verifications using the documented binary multipart payload. */
export async function submitCor(input: SubmitCorInput): Promise<CorVerification> {
  const formData = new FormData();
  formData.append("file", input.file, "camera_cor.jpg");
  const response = (await apiClient.post<unknown>("/me/verifications", formData, {
    headers: { "Content-Type": undefined },
  })).data;
  return mapBackendVerification(response);
}

// ---------- staff review (Admin, or Librarian with COR_REVIEW) ----------

/** V1 GET /staff/verifications */
export async function listCorQueue(params: { status?: VerificationStatus; search?: string } = {}): Promise<StaffCorVerification[]> {
  const response = (await apiClient.get<unknown>("/staff/verifications", {
    params: {
      ...(params.status ? { status: backendStatus(params.status) } : {}),
      ...(params.search?.trim() ? { search: params.search.trim() } : {}),
    },
  })).data;
  if (!Array.isArray(response)) throw new ApiError("UNKNOWN", "The Server returned an invalid verification queue.");
  return response.map(mapBackendStaffVerification);
}

/** V2 POST /staff/verifications/:id/approve. Valid from the term start to the term end. */
export async function approveCor(id: UUID): Promise<StaffCorVerification | CorVerification> {
  const response = (await apiClient.post<unknown>(`/staff/verifications/${encodeURIComponent(id)}/approve`, {})).data;
  return response && typeof response === "object" && "student" in response
    ? mapBackendStaffVerification(response)
    : mapBackendVerification(response);
}

/** V3 POST /staff/verifications/:id/reject. The reason is required and kept; the student may resubmit. */
export async function rejectCor(id: UUID, req: ReviewCorRejectRequest): Promise<StaffCorVerification | CorVerification> {
  const response = (await apiClient.post<unknown>(`/staff/verifications/${encodeURIComponent(id)}/reject`, {
    reason: req.reason,
  })).data;
  return response && typeof response === "object" && "student" in response
    ? mapBackendStaffVerification(response)
    : mapBackendVerification(response);
}

export interface CorDocumentInfo {
  fileName: string;
  simulated: boolean;
  url?: string;
  mimeType?: string;
  fileSize?: number;
}

/** Raw URL builder for the staff verification document endpoint. */
export function getCorDocumentRawUrl(id: UUID): string {
  const base = apiClient.defaults.baseURL || "/api";
  return `${base}/staff/verifications/${encodeURIComponent(id)}/document`;
}

/** GET /staff/verifications/:id/document: Streams the stored COR document for authorized staff. */
export async function getCorDocumentInfo(id: UUID): Promise<CorDocumentInfo> {
  const response = await apiClient.get<Blob>(`/staff/verifications/${encodeURIComponent(id)}/document`, {
    responseType: "blob",
  });
  const disposition = (response.headers as Record<string, string | undefined>)["content-disposition"] || "";
  let fileName = "cor_document.jpg";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  if (match?.[1]) fileName = match[1];
  const mimeType = response.data?.type || (response.headers as Record<string, string | undefined>)["content-type"] || "image/jpeg";
  const fileSize = response.data?.size ?? 0;
  const url = URL.createObjectURL(response.data);
  return { fileName, simulated: false, url, mimeType, fileSize };
}

/** GET /me/verifications/:id/document: Streams the student's own stored COR document. */
export async function getMyCorDocumentInfo(id: UUID): Promise<CorDocumentInfo> {
  const response = await apiClient.get<Blob>(`/me/verifications/${encodeURIComponent(id)}/document`, {
    responseType: "blob",
  });
  const disposition = (response.headers as Record<string, string | undefined>)["content-disposition"] || "";
  let fileName = "cor_document.jpg";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  if (match?.[1]) fileName = match[1];
  const mimeType = response.data?.type || (response.headers as Record<string, string | undefined>)["content-type"] || "image/jpeg";
  const fileSize = response.data?.size ?? 0;
  const url = URL.createObjectURL(response.data);
  return { fileName, simulated: false, url, mimeType, fileSize };
}

/** GET /staff/verifications/:id: fetch detail of a single verification for staff review. */
export async function getStaffVerification(id: UUID): Promise<StaffCorVerification> {
  const response = (await apiClient.get<unknown>(`/staff/verifications/${encodeURIComponent(id)}`)).data;
  return mapBackendStaffVerification(response);
}

/** GET /me/verifications/:id: student views their own verification record. */
export async function getMyVerification(id: UUID): Promise<CorVerification> {
  const response = (await apiClient.get<unknown>(`/me/verifications/${encodeURIComponent(id)}`)).data;
  return mapBackendVerification(response);
}