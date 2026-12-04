// Server/routes/authorRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import { getAuthorsHandler } from "../controllers/bookController.js";
import {
  createAuthorHandler,
  deleteAuthorHandler,
  updateAuthorHandler,
  validateIdParam,
} from "../controllers/catalogController.js";

const router = Router();
const catalogManage = requirePermission("CATALOG_MANAGE");

router.use(authMiddleware);

// Catalog helper list (any authenticated user)
router.get("/", getAuthorsHandler);

router.post("/", catalogManage, createAuthorHandler);
router.patch("/:id", catalogManage, validateIdParam("Author"), updateAuthorHandler);
router.delete("/:id", catalogManage, validateIdParam("Author"), deleteAuthorHandler);

export default router;
