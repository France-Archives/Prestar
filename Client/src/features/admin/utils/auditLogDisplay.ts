import type { AuditLog } from "@/types";
import { TIME_ZONE } from "@/utils/constants";

const ACTION_LABELS: Record<string, string> = {
  FINE_WAIVED: "Waived a fine",
  FINE_SETTLED: "Settled a fine",
  FINE_ASSESSED: "Assessed a fine",
  FINE_UPDATED: "Updated a fine",
  PAYMENT_RECORDED: "Recorded a payment",
  PAYMENT_VOIDED: "Voided a payment",
  REQUEST_APPROVED: "Approved a borrowing request",
  REQUEST_REJECTED: "Rejected a borrowing request",
  REQUEST_CANCELLED: "Cancelled a borrowing request",
  REQUEST_CREATED: "Submitted a borrowing request",
  REQUEST_UPDATED: "Updated a borrowing request",
  LOAN_RETURNED: "Returned a borrowed book",
  LOAN_MARKED_LOST: "Marked a loan as lost",
  HANDOVER_CLAIMED: "Confirmed a book handover",
  LOAN_UPDATED: "Updated a loan",
  LOAN_RENEWED: "Renewed a loan",
  COR_APPROVED: "Approved a COR submission",
  COR_REJECTED: "Rejected a COR submission",
  COR_SUBMITTED: "Submitted a COR document",
  COR_UPDATED: "Updated a COR record",
  BOOK_CREATED: "Added a book",
  BOOK_UPDATED: "Updated a book",
  BOOK_DELETED: "Removed a book",
  BOOK_COPY_ADDED: "Added a book copy",
  BOOK_COPY_UPDATED: "Updated a book copy",
  BOOK_COPY_DELETED: "Removed a book copy",
  CATEGORY_CREATED: "Added a category",
  AUTHOR_CREATED: "Added an author",
  LIBRARIAN_CREATED: "Created a librarian account",
  ADMIN_CREATED: "Created an admin account",
  USER_STATUS_CHANGED: "Changed a user's account status",
  USER_UPDATED: "Updated a user account",
  USER_REGISTERED: "Registered a user account",
  TERM_CREATED: "Created an academic term",
  TERM_UPDATED: "Updated an academic term",
  RESERVATION_PLACED: "Placed a book reservation",
  RESERVATION_UPDATED: "Updated a reservation",
  USER_CATEGORY_PREFERENCES_INSERT: "Added a category preference",
  USER_CATEGORY_PREFERENCES_DELETE: "Removed a category preference",
  USER_CATEGORY_PREFERENCES_UPDATE: "Updated a category preference",
  USERS_INSERT: "Created a user account",
  USERS_UPDATE: "Updated a user account",
  USERS_DELETE: "Removed a user account",
  STUDENTS_INSERT: "Created a student profile",
  STUDENTS_UPDATE: "Updated a student profile",
  STUDENT_VERIFICATIONS_INSERT: "Submitted a COR verification",
  STUDENT_VERIFICATIONS_UPDATE: "Updated a COR verification",
  BORROW_REQUESTS_INSERT: "Submitted a borrowing request",
  BORROW_REQUESTS_UPDATE: "Updated a borrowing request",
  BORROWED_BOOKS_INSERT: "Created a loan record",
  BORROWED_BOOKS_UPDATE: "Updated a loan record",
  PENALTIES_INSERT: "Assessed a fine",
  PENALTIES_UPDATE: "Updated a fine",
  PENALTIES_DELETE: "Removed a fine record",
  PAYMENTS_INSERT: "Recorded a payment",
  PAYMENTS_UPDATE: "Updated a payment",
  PAYMENTS_DELETE: "Removed a payment record",
};

const SENSITIVE_KEY = /(pass(word)?|hash|token|secret|salt|otp|pin|api[_-]?key|auth[_-]?code|session)/i;

const MINUTE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function toSentenceCase(raw: string): string {
  const cleaned = raw.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase();
  if (!cleaned) return "Recorded an activity";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/** Converts an audit action code to a readable sentence (no raw codes or table names). */
export function readableAuditAction(action: string): string {
  const normalized = action.trim().toUpperCase();
  if (ACTION_LABELS[normalized]) return ACTION_LABELS[normalized];

  const insertMatch = normalized.match(/^(.+)_INSERT$/);
  if (insertMatch) {
    const noun = insertMatch[1].replace(/_/g, " ").toLowerCase().replace(/s$/, "");
    return `Added ${noun}`;
  }
  const updateMatch = normalized.match(/^(.+)_UPDATE$/);
  if (updateMatch) {
    const noun = updateMatch[1].replace(/_/g, " ").toLowerCase().replace(/s$/, "");
    return `Updated ${noun}`;
  }
  const deleteMatch = normalized.match(/^(.+)_DELETE$/);
  if (deleteMatch) {
    const noun = deleteMatch[1].replace(/_/g, " ").toLowerCase().replace(/s$/, "");
    return `Removed ${noun}`;
  }

  return toSentenceCase(normalized);
}

/** Clean activity sentence for table rows: prefers clean summary when it has no raw codes/tables, otherwise mapped action. */
export function readableAuditActivity(log: AuditLog): string {
  const rawSummary = (log.summary ?? "").trim();
  const looksRaw = !rawSummary
    || /[A-Z0-9]+_[A-Z0-9_]+/.test(rawSummary)
    || /\b[a-z]+_[a-z_]+\b/.test(rawSummary)
    || /\b(INSERT|UPDATE|DELETE)\b/.test(rawSummary);
  if (!looksRaw) return rawSummary;
  return readableAuditAction(log.action || log.rawAction || "");
}

export type AuditIconKind = "fine" | "book" | "request" | "cor" | "user" | "preference" | "term" | "default";

export function auditIconKind(log: AuditLog): AuditIconKind {
  const key = `${log.action} ${log.entityType} ${log.entityTable ?? ""}`.toUpperCase();
  if (key.includes("PREFERENCE")) return "preference";
  if (key.includes("FINE") || key.includes("PAYMENT") || key.includes("PENALT")) return "fine";
  if (key.includes("COR") || key.includes("VERIFICATION")) return "cor";
  if (key.includes("REQUEST") || key.includes("HANDOVER") || key.includes("RESERVATION")) return "request";
  if (key.includes("BOOK") || key.includes("LOAN") || key.includes("CATEGORY") || key.includes("AUTHOR")) return "book";
  if (key.includes("TERM")) return "term";
  if (key.includes("USER") || key.includes("STUDENT") || key.includes("LIBRARIAN") || key.includes("ADMIN")) return "user";
  return "default";
}

export interface GroupedAuditLog {
  id: string;
  primary: AuditLog;
  entries: AuditLog[];
  count: number;
}

function manilaMinuteKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return MINUTE_FMT.format(d);
}

/** Groups identical entries (same user, action, record, same Asia/Manila minute) while preserving order. */
export function groupAuditLogs(rows: AuditLog[]): GroupedAuditLog[] {
  const groups: GroupedAuditLog[] = [];
  const byKey = new Map<string, GroupedAuditLog>();

  for (const row of rows) {
    const minute = manilaMinuteKey(row.createdAt);
    const key = [
      row.actorUserId || row.actorName,
      row.action.toUpperCase(),
      row.entityType.toUpperCase(),
      row.entityId ?? "",
      minute,
    ].join("|");

    const existing = byKey.get(key);
    if (existing) {
      existing.entries.push(row);
      existing.count += 1;
    } else {
      const group: GroupedAuditLog = {
        id: row.id,
        primary: row,
        entries: [row],
        count: 1,
      };
      byKey.set(key, group);
      groups.push(group);
    }
  }

  return groups;
}

/** Client-side defense-in-depth redaction for passwords, hashes, and tokens. */
export function redactSensitiveAuditData(
  obj: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!obj || typeof obj !== "object") return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEY.test(key)) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      clean[key] = redactSensitiveAuditData(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return Object.keys(clean).length > 0 ? clean : null;
}
