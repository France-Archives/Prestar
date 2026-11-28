// Server/routes/staffDashboardRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";
import {
  getBooksToRelease,
  getStaffDashboard,
  getStaffStudentPenaltyCheck,
  listStaffStudents,
} from "../controllers/staffDashboardController.js";

const router = Router();
const staffOnly = requireRole(["Librarian", "Admin"]);

// Librarians and Admins can view the staff circulation dashboard
router.get("/staff/dashboard", authMiddleware, staffOnly, getStaffDashboard);

// Librarians and Admins can view the queue of books awaiting release
router.get("/staff/books-to-release", authMiddleware, staffOnly, getBooksToRelease);

// Staff circulation student lookup and penalty check
router.get("/staff/students", authMiddleware, staffOnly, listStaffStudents);
router.get("/staff/students/:studentId/penalty-check", authMiddleware, staffOnly, getStaffStudentPenaltyCheck);

export default router;
