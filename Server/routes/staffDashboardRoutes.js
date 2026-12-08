// Server/routes/staffDashboardRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import {
  getBooksToRelease,
  getStaffAnalytics,
  getStaffDashboard,
  getStaffStudentPenaltyCheck,
  getStudentByDeskCode,
  listStaffStudents,
} from "../controllers/staffDashboardController.js";

const router = Router();
const staffOnly = requirePermission("CIRCULATION");

// Circulation staff dashboard
router.get("/staff/dashboard", authMiddleware, staffOnly, getStaffDashboard);
router.get("/staff/dashboard/analytics", authMiddleware, staffOnly, getStaffAnalytics);

// Queue of books awaiting release
router.get("/staff/books-to-release", authMiddleware, staffOnly, getBooksToRelease);

// Staff circulation student lookup and penalty check
router.get("/staff/students", authMiddleware, staffOnly, listStaffStudents);
router.get("/staff/desk-code/:code", authMiddleware, staffOnly, getStudentByDeskCode);
router.get("/staff/students/:studentId/penalty-check", authMiddleware, staffOnly, getStaffStudentPenaltyCheck);

export default router;
