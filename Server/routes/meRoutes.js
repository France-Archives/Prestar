// Server/routes/meRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { applyHandler, mineHandler } from "../controllers/librarianApplicationController.js";

const router = Router();
// A student asks for librarian access; an admin decides (see adminRoutes).
router.get("/librarian-application", authMiddleware, mineHandler);
router.post("/librarian-application", authMiddleware, requirePermission("STUDENT_SELF"), applyHandler);

export default router;
