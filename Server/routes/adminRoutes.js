// Server/routes/adminRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import {
  broadcastHandler, createRoleHandler, deleteRoleHandler, getAllNotificationsHandler, getPermissionsHandler,
  getRolesHandler, getSettingsHandler, setUserRolesHandler, updateRoleHandler, updateSettingHandler,
} from "../controllers/rbacController.js";
import {
  createAdminAccount,
  createLibrarianAccount,
  getAdminStudentDetailsHandler,
  updateUserStatusHandler,
} from "../controllers/adminController.js";
import {
  approveHandler, listHandler as listApplicationsHandler, rejectHandler,
} from "../controllers/librarianApplicationController.js";
import { getAdminCirculationOverviewHandler, getAdminDashboard } from "../controllers/adminDashboardController.js";
import {
  getBorrowingReportHandler,
  getFinesReportHandler,
  getOverdueReportHandler,
  getPopularBooksReportHandler,
} from "../controllers/adminReportsController.js";
import { getUsers } from "../controllers/userController.js";
import {
  approveVerificationHandler,
  getStaffQueue,
  getStaffVerificationDetails,
  rejectVerificationHandler,
  streamVerificationDocument,
} from "../controllers/verificationController.js";
import {
  getAuditLogsHandler,
} from "../controllers/auditLogController.js";
import {
  createAcademicTermHandler,
  getAcademicTermDetailsHandler,
  getAcademicTermsHandler,
  updateAcademicTermHandler,
} from "../controllers/academicTermController.js";
import {
  createSuspensionHandler,
  liftSuspensionHandler,
  listActiveSuspensionsHandler,
  listUserSuspensionsHandler,
} from "../controllers/suspensionController.js";

const router = Router();

// Every admin route checks its own RBAC permission (stored in the database).
router.use(authMiddleware);
const can = requirePermission;

// Dashboard and reports
router.get("/dashboard", can("REPORTS_VIEW"), getAdminDashboard);
router.get("/circulation-overview", can("REPORTS_VIEW"), getAdminCirculationOverviewHandler);
router.get("/reports/borrowing", can("REPORTS_VIEW"), getBorrowingReportHandler);
router.get("/reports/overdue", can("REPORTS_VIEW"), getOverdueReportHandler);
router.get("/reports/fines", can("REPORTS_VIEW"), getFinesReportHandler);
router.get("/reports/popular-books", can("REPORTS_VIEW"), getPopularBooksReportHandler);

// Users, staff accounts and their roles
router.get("/users", can("USER_MANAGE"), getUsers);
router.get("/librarian-applications", can("USER_MANAGE"), listApplicationsHandler);
router.post("/librarian-applications/:id/approve", can("USER_MANAGE"), approveHandler);
router.post("/librarian-applications/:id/reject", can("USER_MANAGE"), rejectHandler);
router.put("/users/:id/roles", can("USER_MANAGE"), setUserRolesHandler);
router.post("/librarians", can("USER_MANAGE"), createLibrarianAccount);
router.post("/create-librarian", can("USER_MANAGE"), createLibrarianAccount);
router.post("/admins", can("USER_MANAGE"), createAdminAccount);
router.post("/create-admin", can("USER_MANAGE"), createAdminAccount);

// Roles and permissions (role list is also needed to assign roles to users)
router.get("/permissions", can("ROLE_MANAGE", "USER_MANAGE"), getPermissionsHandler);
router.get("/roles", can("ROLE_MANAGE", "USER_MANAGE"), getRolesHandler);
router.post("/roles", can("ROLE_MANAGE"), createRoleHandler);
router.patch("/roles/:id", can("ROLE_MANAGE"), updateRoleHandler);
router.delete("/roles/:id", can("ROLE_MANAGE"), deleteRoleHandler);

// Account status and student details
router.patch("/users/:id/status", can("USER_MANAGE"), updateUserStatusHandler);
router.put("/users/:id/status", can("USER_MANAGE"), updateUserStatusHandler);
router.get("/students/:studentId", can("USER_MANAGE"), getAdminStudentDetailsHandler);

// Student suspensions (block borrowing, reserving and renewing)
router.get("/suspensions", can("USER_MANAGE"), listActiveSuspensionsHandler);
router.post("/suspensions/:id/lift", can("USER_MANAGE"), liftSuspensionHandler);
router.get("/users/:id/suspensions", can("USER_MANAGE"), listUserSuspensionsHandler);
router.post("/users/:id/suspensions", can("USER_MANAGE"), createSuspensionHandler);

// COR verification aliases
router.get("/verifications", can("COR_REVIEW"), getStaffQueue);
router.get("/verifications/:id", can("COR_REVIEW"), getStaffVerificationDetails);
router.post("/verifications/:id/approve", can("COR_REVIEW"), approveVerificationHandler);
router.post("/verifications/:id/reject", can("COR_REVIEW"), rejectVerificationHandler);
router.get("/verifications/:id/document", can("COR_REVIEW"), streamVerificationDocument);

// Audit logs
router.get("/audit-logs", can("AUDIT_VIEW"), getAuditLogsHandler);

// Academic terms
router.get("/academic-terms", can("TERM_MANAGE"), getAcademicTermsHandler);
router.get("/academic-terms/:id", can("TERM_MANAGE"), getAcademicTermDetailsHandler);
router.post("/academic-terms", can("TERM_MANAGE"), createAcademicTermHandler);
router.patch("/academic-terms/:id", can("TERM_MANAGE"), updateAcademicTermHandler);
router.put("/academic-terms/:id", can("TERM_MANAGE"), updateAcademicTermHandler);

// System settings and notification management
router.get("/settings", can("SETTINGS_MANAGE"), getSettingsHandler);
router.patch("/settings/:key", can("SETTINGS_MANAGE"), updateSettingHandler);
router.get("/notifications", can("NOTIFY_BROADCAST"), getAllNotificationsHandler);
router.post("/notifications/broadcast", can("NOTIFY_BROADCAST"), broadcastHandler);

export default router;
