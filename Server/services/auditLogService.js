// Server/services/auditLogService.js
import { QueryTypes } from "sequelize";
import { AuditLog, sequelize } from "../models/index.js";
import { addDays, startOfLibraryDay, todayInLibraryTz } from "../utils/libraryDate.js";

// a real calendar day, not just the shape (2031-13-45 is not one)
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const isRealDay = (s) => isDay(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const validOrNull = (d) => (Number.isNaN(d.getTime()) ? null : d);

/** First instant of the filter's start day (a YYYY-MM-DD is a library-local day). */
function parseStartDate(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const clean = dateStr.trim();
  if (isDay(clean)) return isRealDay(clean) ? startOfLibraryDay(clean) : null;
  return validOrNull(new Date(clean));
}

/** Exclusive end: the first instant after the filter's end day (so the whole last day is included). */
function parseEndExclusive(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const clean = dateStr.trim();
  if (isDay(clean)) return isRealDay(clean) ? startOfLibraryDay(addDays(clean, 1)) : null;
  const d = new Date(clean);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCHours(24, 0, 0, 0);
  return d;
}

/**
 * Resolves the effective actor user ID from the audit record or its JSON values.
 */
export function extractActorUserId(row) {
  if (row.actor_user_id) return Number(row.actor_user_id);

  const nv = row.new_values || {};
  const ov = row.old_values || {};

  const possible = [
    nv.received_by,
    nv.waived_by,
    nv.reviewed_by,
    nv.created_by,
    nv.issued_by,
    nv.assigned_by,
    ov.received_by,
    ov.waived_by,
    ov.reviewed_by,
  ];

  for (const id of possible) {
    if (id !== undefined && id !== null && id !== "") {
      const num = Number(id);
      if (!Number.isNaN(num) && num > 0) return num;
    }
  }

  return null;
}

/**
 * Maps raw database action and table into a clean frontend action code, entityType, and summary.
 */
export function interpretAction(row) {
  const table = (row.entity_table || "").toLowerCase();
  const rawAction = (row.action || "").toUpperCase();
  const nv = row.new_values || {};
  const ov = row.old_values || {};

  // If new_values or old_values has a pre-stored explicit summary or action, prioritize it
  if (nv.summary && typeof nv.summary === "string") {
    return {
      action: nv.action || rawAction,
      entityType: nv.entityType || table.toUpperCase(),
      summary: nv.summary,
    };
  }

  // 1. Penalties
  if (table === "penalties") {
    const penaltyType = nv.penalty_type || ov.penalty_type || "Penalty";
    const amount = nv.amount !== undefined ? Number(nv.amount).toFixed(2) : (ov.amount !== undefined ? Number(ov.amount).toFixed(2) : "0.00");

    if (nv.status === "Waived" || (ov.status !== "Waived" && nv.status === "Waived")) {
      const reason = nv.waive_remarks || nv.reason || "Approved waiver";
      return {
        action: "FINE_WAIVED",
        entityType: "FINE",
        summary: `Waived ${penaltyType} penalty of ₱${amount}: ${reason}`,
      };
    }
    if (nv.status === "Paid" || (ov.status !== "Paid" && nv.status === "Paid")) {
      return {
        action: "FINE_SETTLED",
        entityType: "FINE",
        summary: `Settled ${penaltyType} penalty of ₱${amount} in full.`,
      };
    }
    if (rawAction.includes("INSERT")) {
      return {
        action: "FINE_ASSESSED",
        entityType: "FINE",
        summary: `Assessed ${penaltyType} fine of ₱${amount}${nv.reason ? ` (${nv.reason})` : ""}.`,
      };
    }
    return {
      action: "FINE_UPDATED",
      entityType: "FINE",
      summary: `Updated penalty #${row.entity_id || nv.penalty_id || ""}: status is ${nv.status || "Unpaid"}.`,
    };
  }

  // 2. Payments
  if (table === "payments") {
    const amount = Number(nv.amount || ov.amount || 0).toFixed(2);
    const receipt = nv.receipt_no || nv.reference_number || "N/A";
    const method = nv.payment_method || "Cash";
    if (nv.payment_status === "Voided") {
      return {
        action: "PAYMENT_VOIDED",
        entityType: "PAYMENT",
        summary: `Voided ${method} payment of ₱${amount} (Receipt: ${receipt})${nv.void_reason ? `: ${nv.void_reason}` : ""}.`,
      };
    }
    return {
      action: "PAYMENT_RECORDED",
      entityType: "PAYMENT",
      summary: `Recorded ${method} payment of ₱${amount} (Receipt: ${receipt}).`,
    };
  }

  // 3. Borrow Requests
  if (table === "borrow_requests") {
    const reqId = row.entity_id || nv.request_id || ov.request_id || "";
    if (nv.status === "Approved" || (ov.status !== "Approved" && nv.status === "Approved")) {
      return {
        action: "REQUEST_APPROVED",
        entityType: "BORROWING_REQUEST",
        summary: `Approved borrow request #${reqId} and reserved copy for pickup.`,
      };
    }
    if (nv.status === "Rejected") {
      const why = nv.remarks || "Eligibility check failed";
      return {
        action: "REQUEST_REJECTED",
        entityType: "BORROWING_REQUEST",
        summary: `Rejected borrow request #${reqId}: ${why}`,
      };
    }
    if (nv.status === "Cancelled") {
      return {
        action: "REQUEST_CANCELLED",
        entityType: "BORROWING_REQUEST",
        summary: `Cancelled borrow request #${reqId}.`,
      };
    }
    if (rawAction.includes("INSERT")) {
      return {
        action: "REQUEST_CREATED",
        entityType: "BORROWING_REQUEST",
        summary: `Student submitted borrow request #${reqId} for book #${nv.book_id || ""}.`,
      };
    }
    return {
      action: "REQUEST_UPDATED",
      entityType: "BORROWING_REQUEST",
      summary: `Updated borrow request #${reqId} to ${nv.status || "Unknown"}.`,
    };
  }

  // 4. Borrowed Books (Loans)
  if (table === "borrowed_books") {
    const borrowId = row.entity_id || nv.borrow_id || ov.borrow_id || "";
    if (nv.status === "Returned") {
      return {
        action: "LOAN_RETURNED",
        entityType: "LOAN",
        summary: `Received returned borrowed book #${borrowId}.`,
      };
    }
    if (nv.status === "Lost") {
      return {
        action: "LOAN_MARKED_LOST",
        entityType: "LOAN",
        summary: `Marked borrowed book #${borrowId} as lost.`,
      };
    }
    if (rawAction.includes("INSERT")) {
      return {
        action: "HANDOVER_CLAIMED",
        entityType: "LOAN",
        summary: `Confirmed handover & released copy #${nv.copy_id || ""} for loan #${borrowId}.`,
      };
    }
    return {
      action: "LOAN_UPDATED",
      entityType: "LOAN",
      summary: `Updated loan #${borrowId} to ${nv.status || "Active"}.`,
    };
  }

  // 5. Returned Books
  if (table === "returned_books") {
    const borrowId = nv.borrow_id || ov.borrow_id || row.entity_id || "";
    const condition = nv.condition_status || "Good";
    return {
      action: "LOAN_RETURNED",
      entityType: "RETURNED_BOOK",
      summary: `Accepted return for loan #${borrowId} in "${condition}" condition.`,
    };
  }

  // 6. Student Verifications (COR)
  if (table === "student_verifications") {
    const verId = row.entity_id || nv.verification_id || "";
    if (nv.status === "Approved") {
      return {
        action: "COR_APPROVED",
        entityType: "STUDENT_VERIFICATION",
        summary: `Approved student COR verification #${verId}.`,
      };
    }
    if (nv.status === "Rejected") {
      return {
        action: "COR_REJECTED",
        entityType: "STUDENT_VERIFICATION",
        summary: `Rejected student COR verification #${verId}: ${nv.remarks || "Invalid document"}.`,
      };
    }
    if (rawAction.includes("INSERT")) {
      return {
        action: "COR_SUBMITTED",
        entityType: "STUDENT_VERIFICATION",
        summary: `Student submitted Certificate of Registration for verification #${verId}.`,
      };
    }
    return {
      action: "COR_UPDATED",
      entityType: "STUDENT_VERIFICATION",
      summary: `Updated student verification #${verId} status to ${nv.status || ""}.`,
    };
  }

  // 7. Books & Copies
  if (table === "books") {
    const title = nv.title || ov.title || `Book #${row.entity_id || ""}`;
    if (rawAction.includes("INSERT")) {
      return {
        action: "BOOK_CREATED",
        entityType: "BOOK",
        summary: `Added "${title}"${nv.isbn ? ` (ISBN: ${nv.isbn})` : ""} to the library catalog.`,
      };
    }
    if (rawAction.includes("UPDATE")) {
      return {
        action: "BOOK_UPDATED",
        entityType: "BOOK",
        summary: `Updated catalog details for "${title}".`,
      };
    }
    return {
      action: "BOOK_DELETED",
      entityType: "BOOK",
      summary: `Removed book "${title}" from the catalog.`,
    };
  }

  if (table === "book_copies") {
    const acc = nv.accession_no || ov.accession_no || `#${row.entity_id || ""}`;
    if (rawAction.includes("INSERT")) {
      return {
        action: "BOOK_COPY_ADDED",
        entityType: "BOOK_COPY",
        summary: `Added new physical copy (${acc}) in ${nv.condition_status || "Good"} condition.`,
      };
    }
    if (rawAction.includes("UPDATE")) {
      return {
        action: "BOOK_COPY_UPDATED",
        entityType: "BOOK_COPY",
        summary: `Updated copy ${acc}: status "${nv.status || "Available"}", condition "${nv.condition_status || "Good"}".`,
      };
    }
    return {
      action: "BOOK_COPY_DELETED",
      entityType: "BOOK_COPY",
      summary: `Removed copy ${acc} from inventory.`,
    };
  }

  // 8. Categories & Authors
  if (table === "categories") {
    const name = nv.category_name || ov.category_name || "category";
    return {
      action: rawAction.includes("INSERT") ? "CATEGORY_CREATED" : "CATEGORY_UPDATED",
      entityType: "CATEGORY",
      summary: `${rawAction.includes("INSERT") ? "Created" : "Updated"} category "${name}".`,
    };
  }
  if (table === "authors") {
    const name = `${nv.first_name || ""} ${nv.last_name || ""}`.trim() || "Author";
    return {
      action: rawAction.includes("INSERT") ? "AUTHOR_CREATED" : "AUTHOR_UPDATED",
      entityType: "AUTHOR",
      summary: `${rawAction.includes("INSERT") ? "Added" : "Updated"} author "${name}".`,
    };
  }

  // 9. Users & Staff
  if (table === "librarians" && rawAction.includes("INSERT")) {
    return {
      action: "LIBRARIAN_CREATED",
      entityType: "USER",
      summary: `Created new Librarian account (ID #${nv.user_id || row.entity_id || ""}).`,
    };
  }
  if (table === "admins" && rawAction.includes("INSERT")) {
    return {
      action: "ADMIN_CREATED",
      entityType: "USER",
      summary: `Created new Administrator account (ID #${nv.user_id || row.entity_id || ""}).`,
    };
  }
  if (table === "users") {
    const name = `${nv.first_name || ov.first_name || ""} ${nv.last_name || ov.last_name || ""}`.trim();
    if (rawAction.includes("UPDATE")) {
      if (ov.status && nv.status && ov.status !== nv.status) {
        return {
          action: "USER_STATUS_CHANGED",
          entityType: "USER",
          summary: `Changed status of ${name || `User #${row.entity_id}`} from ${ov.status} to ${nv.status}.`,
        };
      }
      return {
        action: "USER_UPDATED",
        entityType: "USER",
        summary: `Updated user profile for ${name || `User #${row.entity_id}`}.`,
      };
    }
    if (rawAction.includes("INSERT")) {
      return {
        action: "USER_REGISTERED",
        entityType: "USER",
        summary: `Registered ${nv.role || "User"} account for ${name || nv.email || ""}.`,
      };
    }
  }

  // 10. Academic Terms
  if (table === "academic_terms") {
    const name = nv.term_name || ov.term_name || "Academic Term";
    return {
      action: rawAction.includes("INSERT") ? "TERM_CREATED" : "TERM_UPDATED",
      entityType: "ACADEMIC_TERM",
      summary: `${rawAction.includes("INSERT") ? "Created" : "Updated"} academic term "${name}".`,
    };
  }

  // 11. Reservations & Renewals
  if (table === "reservations") {
    return {
      action: rawAction.includes("INSERT") ? "RESERVATION_PLACED" : "RESERVATION_UPDATED",
      entityType: "RESERVATION",
      summary: `${rawAction.includes("INSERT") ? "Placed" : "Updated"} reservation #${row.entity_id || ""}.`,
    };
  }
  if (table === "renewals") {
    return {
      action: "LOAN_RENEWED",
      entityType: "RENEWAL",
      summary: `Processed loan renewal #${row.entity_id || ""}.`,
    };
  }

  // Generic fallback
  return {
    action: rawAction,
    entityType: table ? table.toUpperCase() : "SYSTEM",
    summary: `${rawAction} on ${table || "record"} #${row.entity_id || ""}`.trim(),
  };
}

// ---- SQL twins of interpretAction's action code and of the actor lookup, so filters run in the database. ----
// Keep them in step with interpretAction/extractActorUserId; tests/auditLogsFlow.test.js compares them with it.
const NV = "a.new_values";
const OV = "a.old_values";
const RAW_ACTION = "upper(a.action)";
const INS = `strpos(${RAW_ACTION}, 'INSERT') > 0`;
const UPD = `strpos(${RAW_ACTION}, 'UPDATE') > 0`;
const nvStatus = (v) => `${NV}->>'status' = '${v}'`;
const STATUS_CHANGED = `COALESCE(${OV}->>'status', '') <> '' AND COALESCE(${NV}->>'status', '') <> '' AND ${OV}->>'status' <> ${NV}->>'status'`;

// [entity_table, condition, action], first match wins; a table row with no match falls to the raw action.
const ACTION_RULES = [
  ["penalties", nvStatus("Waived"), "FINE_WAIVED"],
  ["penalties", nvStatus("Paid"), "FINE_SETTLED"],
  ["penalties", INS, "FINE_ASSESSED"],
  ["penalties", "TRUE", "FINE_UPDATED"],
  ["payments", `${NV}->>'payment_status' = 'Voided'`, "PAYMENT_VOIDED"],
  ["payments", "TRUE", "PAYMENT_RECORDED"],
  ["borrow_requests", nvStatus("Approved"), "REQUEST_APPROVED"],
  ["borrow_requests", nvStatus("Rejected"), "REQUEST_REJECTED"],
  ["borrow_requests", nvStatus("Cancelled"), "REQUEST_CANCELLED"],
  ["borrow_requests", INS, "REQUEST_CREATED"],
  ["borrow_requests", "TRUE", "REQUEST_UPDATED"],
  ["borrowed_books", nvStatus("Returned"), "LOAN_RETURNED"],
  ["borrowed_books", nvStatus("Lost"), "LOAN_MARKED_LOST"],
  ["borrowed_books", INS, "HANDOVER_CLAIMED"],
  ["borrowed_books", "TRUE", "LOAN_UPDATED"],
  ["returned_books", "TRUE", "LOAN_RETURNED"],
  ["student_verifications", nvStatus("Approved"), "COR_APPROVED"],
  ["student_verifications", nvStatus("Rejected"), "COR_REJECTED"],
  ["student_verifications", INS, "COR_SUBMITTED"],
  ["student_verifications", "TRUE", "COR_UPDATED"],
  ["books", INS, "BOOK_CREATED"],
  ["books", UPD, "BOOK_UPDATED"],
  ["books", "TRUE", "BOOK_DELETED"],
  ["book_copies", INS, "BOOK_COPY_ADDED"],
  ["book_copies", UPD, "BOOK_COPY_UPDATED"],
  ["book_copies", "TRUE", "BOOK_COPY_DELETED"],
  ["categories", INS, "CATEGORY_CREATED"],
  ["categories", "TRUE", "CATEGORY_UPDATED"],
  ["authors", INS, "AUTHOR_CREATED"],
  ["authors", "TRUE", "AUTHOR_UPDATED"],
  ["librarians", INS, "LIBRARIAN_CREATED"],
  ["admins", INS, "ADMIN_CREATED"],
  ["users", `${UPD} AND ${STATUS_CHANGED}`, "USER_STATUS_CHANGED"],
  ["users", UPD, "USER_UPDATED"],
  ["users", INS, "USER_REGISTERED"],
  ["academic_terms", INS, "TERM_CREATED"],
  ["academic_terms", "TRUE", "TERM_UPDATED"],
  ["reservations", INS, "RESERVATION_PLACED"],
  ["reservations", "TRUE", "RESERVATION_UPDATED"],
  ["renewals", "TRUE", "LOAN_RENEWED"],
];

const ACTION_SQL = `CASE
  WHEN jsonb_typeof(${NV}->'summary') = 'string' AND ${NV}->>'summary' <> '' THEN upper(COALESCE(NULLIF(${NV}->>'action', ''), a.action))
  ${ACTION_RULES.map(([t, cond, code]) => `WHEN lower(COALESCE(a.entity_table, '')) = '${t}' AND ${cond} THEN '${code}'`).join("\n  ")}
  ELSE ${RAW_ACTION} END`;

// Same order as extractActorUserId: the column, else the first positive whole number in these JSON keys.
const ACTOR_KEYS = [
  [NV, "received_by"], [NV, "waived_by"], [NV, "reviewed_by"], [NV, "created_by"], [NV, "issued_by"], [NV, "assigned_by"],
  [OV, "received_by"], [OV, "waived_by"], [OV, "reviewed_by"],
];
const ACTOR_ID_SQL = `COALESCE(a.actor_user_id, ${ACTOR_KEYS.map(([col, k]) =>
  `CASE WHEN ${col}->>'${k}' ~ '^[0-9]{1,18}$' THEN NULLIF((${col}->>'${k}')::bigint, 0) END`).join(", ")})`;
const ACTOR_JOIN = `LEFT JOIN users u ON u.user_id = ${ACTOR_ID_SQL}`;
const ROLE_SQL = `COALESCE(upper(NULLIF(u.role, '')), CASE WHEN a.entity_table IN ('penalties', 'payments') THEN 'LIBRARIAN' ELSE 'ADMIN' END)`;

const SENSITIVE_AUDIT_KEY = /(pass(word)?|hash|token|secret|salt|otp|pin|api[_-]?key|auth[_-]?code|session)/i;

function sanitizeAuditValues(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(sanitizeAuditValues);
  if (typeof value !== "object") return value;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_AUDIT_KEY.test(key)) continue;
    out[key] = sanitizeAuditValues(val);
  }
  return out;
}

function formatRow(raw) {
  const effectiveActorId = extractActorUserId(raw);
  const actorName = raw.actor_found !== null
    ? `${raw.actor_first_name || ""} ${raw.actor_last_name || ""}`.trim() || raw.actor_email || "Staff User"
    : "System";
  const interpreted = interpretAction(raw);

  return {
    id: String(raw.audit_id),
    auditId: String(raw.audit_id),
    actorUserId: effectiveActorId ? String(effectiveActorId) : "",
    actorName,
    actorRole: raw.actor_role_final, // "ADMIN" | "LIBRARIAN" | "STUDENT"
    action: interpreted.action,
    rawAction: raw.action ? String(raw.action) : interpreted.action,
    entityType: interpreted.entityType,
    entityTable: raw.entity_table ? String(raw.entity_table) : undefined,
    entityId: raw.entity_id ? String(raw.entity_id) : null,
    summary: interpreted.summary,
    oldValues: sanitizeAuditValues(raw.old_values),
    newValues: sanitizeAuditValues(raw.new_values),
    createdAt: raw.created_at ? new Date(raw.created_at).toISOString() : new Date().toISOString(),
  };
}

const ROW_COLUMNS = `a.audit_id, a.actor_user_id, a.action, a.entity_table, a.entity_id, a.old_values, a.new_values, a.created_at,
  u.user_id AS actor_found, u.first_name AS actor_first_name, u.last_name AS actor_last_name, u.email AS actor_email,
  ${ROLE_SQL} AS actor_role_final`;
const SCAN_CHUNK = 500;

/**
 * Lists audit logs with date filtering (from, to), actor role, search, and pagination.
 * Date, actor role and action filters, ordering and paging run in SQL. Only the free-text search
 * reads the generated summary sentence, which exists only in interpretAction, so a search scans the
 * rows the other filters leave, SCAN_CHUNK at a time (bounded memory, still O(matching rows)).
 *
 * @param {object} params
 * @param {string} [params.from] - YYYY-MM-DD (a library-local day)
 * @param {string} [params.to] - YYYY-MM-DD (a library-local day, whole day included)
 * @param {string} [params.actorRole] - "ADMIN" | "LIBRARIAN" | "STUDENT"
 * @param {string} [params.action] - Action code filter
 * @param {string} [params.search] - Search text; with no from/to it covers the last 12 months (meta.searchFrom)
 * @param {number|string} [params.page=1]
 * @param {number|string} [params.pageSize=15]
 * @param {number|string} [params.limit=15]
 * @returns {Promise<{ data: Array<object>, meta: { page: number, pageSize: number, total: number }, auditLogs: Array<object> }>}
 */
export async function getAuditLogs(params = {}) {
  const { from, to, actorRole, action, search, page = 1, pageSize, limit } = params;

  // 1e6 pages keeps the offset far inside a bigint.
  const numPage = Math.min(1_000_000, Math.max(1, parseInt(page, 10) || 1));
  const numPageSize = Math.max(1, Math.min(100, parseInt(pageSize || limit, 10) || 15));
  const offset = (numPage - 1) * numPageSize;

  const conditions = [];
  const replacements = {};
  let startDate = parseStartDate(from);
  const endExclusive = parseEndExclusive(to);
  const q = typeof search === "string" ? search.trim().toLowerCase() : "";
  // A search formats every row it scans (see above): with no date given, look at the last 12 months only.
  let searchFrom;
  if (q && !startDate && !endExclusive) {
    const d = new Date(`${todayInLibraryTz()}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 12);
    searchFrom = d.toISOString().slice(0, 10);
    startDate = startOfLibraryDay(searchFrom);
  }
  if (startDate) { conditions.push("a.created_at >= :startDate"); replacements.startDate = startDate; }
  if (endExclusive) { conditions.push("a.created_at < :endDate"); replacements.endDate = endExclusive; }
  if (typeof actorRole === "string" && actorRole.trim()) {
    conditions.push(`${ROLE_SQL} = :role`);
    replacements.role = actorRole.trim().toUpperCase();
  }
  if (typeof action === "string" && action.trim()) {
    // strpos, not LIKE: the text is literal and may contain % or _
    conditions.push(`strpos(${ACTION_SQL}, :action) > 0`);
    replacements.action = action.trim().toUpperCase();
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const fromSql = `FROM audit_logs a ${ACTOR_JOIN} ${where}`;
  const order = "ORDER BY a.created_at DESC, a.audit_id DESC";
  const select = (limitN, offsetN) =>
    sequelize.query(`SELECT ${ROW_COLUMNS} ${fromSql} ${order} LIMIT :limitN OFFSET :offsetN`, {
      type: QueryTypes.SELECT,
      replacements: { ...replacements, limitN, offsetN },
    });

  let rows;
  let total;
  if (!q) {
    [rows, [{ total }]] = await Promise.all([
      select(numPageSize, offset),
      sequelize.query(`SELECT count(*)::int AS total ${fromSql}`, { type: QueryTypes.SELECT, replacements }),
    ]);
    rows = rows.map(formatRow);
  } else {
    rows = [];
    total = 0;
    for (let at = 0; ; at += SCAN_CHUNK) {
      const chunk = await select(SCAN_CHUNK, at);
      for (const item of chunk.map(formatRow)) {
        if ([item.summary, item.actorName, item.action, item.entityType].some((v) => v.toLowerCase().includes(q))) {
          if (total >= offset && rows.length < numPageSize) rows.push(item);
          total += 1;
        }
      }
      if (chunk.length < SCAN_CHUNK) break;
    }
  }

  return {
    data: rows,
    auditLogs: rows,
    meta: { page: numPage, pageSize: numPageSize, total, ...(searchFrom && { searchFrom }) },
  };
}

/**
 * Explicit helper to record an audit log entry from application logic if needed.
 */
export async function recordAuditEntry({
  actorUserId,
  action,
  entityTable,
  entityId,
  summary,
  oldValues = null,
  newValues = null,
  ipAddress = null,
  userAgent = null,
  transaction = null,
}) {
  const payload = {
    actor_user_id: actorUserId ? Number(actorUserId) : null,
    action: action || "MANUAL_AUDIT",
    entity_table: entityTable || "system",
    entity_id: entityId ? String(entityId) : null,
    old_values: oldValues,
    new_values: summary ? { ...(newValues || {}), summary } : newValues,
    ip_address: ipAddress,
    user_agent: userAgent,
    created_at: new Date(),
  };

  return AuditLog.create(payload, { transaction });
}

export default {
  getAuditLogs,
  recordAuditEntry,
};
