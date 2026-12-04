// Server/routes/categoryRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import {
  createCategoryHandler,
  getCategoriesHandler,
  getBooks,
} from "../controllers/bookController.js";
import { validateCreateCategory } from "../validators/categoryValidator.js";
import { validateBookListQuery } from "../validators/bookValidator.js";
import { deleteCategoryHandler, updateCategoryHandler, validateIdParam } from "../controllers/catalogController.js";

const router = Router();

router.use(authMiddleware);

// Public dropdown read: list all categories
router.get("/", getCategoriesHandler);

// Staff category creation: add a new category
router.post("/", requirePermission("CATALOG_MANAGE"), validateCreateCategory, createCategoryHandler);
router.patch("/:id", requirePermission("CATALOG_MANAGE"), validateIdParam("Category"), updateCategoryHandler);
router.delete("/:id", requirePermission("CATALOG_MANAGE"), validateIdParam("Category"), deleteCategoryHandler);

// Public catalog read: get books filtered by category ID from route param
router.get("/:id/books", validateBookListQuery, getBooks);

export default router;
