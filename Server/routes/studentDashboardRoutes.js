import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { getDeskCode, getStudentDashboard } from "../controllers/studentDashboardController.js";

const router = Router();

router.get("/me/dashboard", authMiddleware, requirePermission("STUDENT_SELF"), getStudentDashboard);
router.get("/student-dashboard", authMiddleware, requirePermission("STUDENT_SELF"), getStudentDashboard);
router.get("/me/desk-code", authMiddleware, requirePermission("STUDENT_SELF"), getDeskCode);

export default router;
