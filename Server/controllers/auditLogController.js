// Server/controllers/auditLogController.js
import { getAuditLogs } from "../services/auditLogService.js";

/**
 * GET /api/admin/audit-logs or GET /api/audit-logs
 *
 * Query params:
 * - from: YYYY-MM-DD
 * - to: YYYY-MM-DD
 * - actorRole: ADMIN | LIBRARIAN | STUDENT
 * - action: action code filter
 * - search: keyword search
 * - page: 1-based page number
 * - pageSize / limit: items per page
 */
export async function getAuditLogsHandler(req, res, next) {
  try {
    const result = await getAuditLogs(req.query);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}
