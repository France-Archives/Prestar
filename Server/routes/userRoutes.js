// Server/routes/userRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { getUsers } from "../controllers/userController.js";

const router = Router();

// Users with USER_MANAGE (admins) can list all users sorted by role and status
router.get("/", authMiddleware, requirePermission("USER_MANAGE"), getUsers);

export default router;
