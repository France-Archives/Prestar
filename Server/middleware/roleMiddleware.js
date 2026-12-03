// Server/middleware/roleMiddleware.js
import { getUserAccess } from "../services/rbacService.js";

/** Loads (once per request) the user's roles and permission codes from the database. */
export async function loadAccess(req) {
  if (!req.user) return { roles: [], permissions: [] };
  if (!req.access) req.access = await getUserAccess(req.user.id);
  return req.access;
}

/** Allows the request when the user holds ANY of the given permissions (RBAC, stored in the database). */
export function requirePermission(...codes) {
  if (codes.length === 0) throw new TypeError("requirePermission expects at least one permission code.");
  return async function permissionMiddleware(req, res, next) {
    if (!req.user) return res.status(401).json({ error: "Authentication required." });
    try {
      const { permissions } = await loadAccess(req);
      if (codes.some((code) => permissions.includes(code))) return next();
      return res.status(403).json({ error: "You don't have permission to do this." });
    } catch (error) {
      return next(error);
    }
  };
}

export function requireRole(allowedRoles) {
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    throw new TypeError("requireRole expects a non-empty array of role names.");
  }

  const allowed = new Set(allowedRoles);
  return function roleMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required." });
    }
    if (!allowed.has(req.user.role)) {
      return res.status(403).json({ error: "Forbidden." });
    }
    return next();
  };
}

export default requireRole;