// Server/middleware/selfAction.js
// No acting on yourself: a staff action whose target student is the acting user is refused, so an upgraded
// student cannot approve, release, waive or review their own records. One helper, used by every staff route.
import { sequelize } from "../models/index.js";
import { QueryTypes } from "sequelize";
import { loadAccess } from "./roleMiddleware.js";

export const SELF_ACTION = {
  status: 403,
  code: "SELF_ACTION",
  message: "You can't do this on your own record. Ask another librarian.",
};

export const isSelfAction = (actorId, targetUserId) =>
  targetUserId != null && String(targetUserId) === String(actorId);

// Student who owns the record, found from the record's id.
const OWNER_SQL = {
  request: "SELECT user_id AS owner FROM borrow_requests WHERE request_id = :id",
  loan: "SELECT r.user_id AS owner FROM borrowed_books b JOIN borrow_requests r ON r.request_id = b.request_id WHERE b.borrow_id = :id",
  fine: "SELECT r.user_id AS owner FROM penalties p JOIN borrowed_books b ON b.borrow_id = p.borrow_id JOIN borrow_requests r ON r.request_id = b.request_id WHERE p.penalty_id = :id",
  payment: "SELECT r.user_id AS owner FROM payments y JOIN penalties p ON p.penalty_id = y.penalty_id JOIN borrowed_books b ON b.borrow_id = p.borrow_id JOIN borrow_requests r ON r.request_id = b.request_id WHERE y.payment_id = :id",
  cor: "SELECT user_id AS owner FROM student_verifications WHERE verification_id = :id",
};

/**
 * Route middleware: `refuseSelfAction("loan")` reads the id from req.params (:id, :loanId or :paymentId).
 * With { onlyStaff: true } it only applies to callers who hold CIRCULATION, so a student reporting their
 * own loan lost (allowed) is not blocked.
 */
export function refuseSelfAction(kind, { onlyStaff = false } = {}) {
  return async function selfActionMiddleware(req, res, next) {
    try {
      const id = req.params.id ?? req.params.loanId ?? req.params.paymentId;
      if (!/^\d{1,15}$/.test(String(id))) return next();
      if (onlyStaff && !(await loadAccess(req)).permissions.includes("CIRCULATION")) return next();
      const [row] = await sequelize.query(OWNER_SQL[kind], { replacements: { id }, type: QueryTypes.SELECT });
      if (row && isSelfAction(req.user.id, row.owner)) {
        return res.status(SELF_ACTION.status).json({ error: SELF_ACTION.message, message: SELF_ACTION.message, code: SELF_ACTION.code });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
