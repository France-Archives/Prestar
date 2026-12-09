// Server/routes/penaltyRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { refuseSelfAction } from "../middleware/selfAction.js";
import {
  getFinesHandler,
  recordPaymentHandler,
  waiveFineHandler,
  getPaymentsHandler,
  voidPaymentHandler,
  getMyFinesHandler,
  payOnlineHandler,
} from "../controllers/penaltyController.js";

const router = Router();
const staffOnly = requirePermission("FINE_PAYMENT");

router.use(authMiddleware);

// Settled payments history for staff Payment Recording screen (Payment History table)
// Placed before /:id routes so "payments" is not parsed as an ID parameter
router.get("/payments", staffOnly, getPaymentsHandler);

// Admin voids a payment recorded by mistake (the fine becomes unpaid again)
router.post("/payments/:paymentId/void", requirePermission("FINE_WAIVE"), refuseSelfAction("payment"), voidPaymentHandler);

// Staff list of fines (defaults to all, or filtered by ?status=Unpaid, etc.)
router.get("/", staffOnly, getFinesHandler);

// Librarian records and approves cash payment in full with receipt number
router.post("/:id/payments", staffOnly, refuseSelfAction("fine"), recordPaymentHandler);

// Admin waives penalty (librarians cannot waive)
router.post("/:id/waive", requirePermission("FINE_WAIVE"), refuseSelfAction("fine"), waiveFineHandler);

// Student opens a Xendit checkout for their own fine
router.post("/:id/pay-online", requirePermission("STUDENT_SELF"), payOnlineHandler);

// Student gets their own penalties
router.get("/my", getMyFinesHandler);

export default router;
