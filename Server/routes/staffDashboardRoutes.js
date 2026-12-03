// Server/routes/staffDashboardRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { getBooksToRelease, getStaffDashboard } from "../controllers/staffDashboardController.js";

const router = Router();

// Librarians and Admins can view the staff circulation dashboard
router.get("/staff/dashboard", authMiddleware, requirePermission("CIRCULATION"), getStaffDashboard);

// Librarians and Admins can view the queue of books awaiting release
router.get("/staff/books-to-release", authMiddleware, requirePermission("CIRCULATION"), getBooksToRelease);

export default router;

