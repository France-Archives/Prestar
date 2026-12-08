// Server/routes/bookRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import {
  createBookHandler,
  getAuthorsHandler,
  getBook,
  getBookCover,
  getBooks,
  getCategoriesHandler,
  getPublicCovers,
  getTopBooks,
  updateBookHandler,
} from "../controllers/bookController.js";
import handleCoverUpload from "../middleware/coverUpload.js";
import {
  validateBookId,
  validateBookListQuery,
  validateCreateBook,
  validateUpdateBook,
} from "../validators/bookValidator.js";

import {
  getBookCopiesHandler,
  updateBookShelfHandler,
  updateCopyShelfHandler,
} from "../controllers/shelfLocatorController.js";
import {
  validateCopyId,
  validateUpdateShelfLocation,
} from "../validators/shelfLocatorValidator.js";
import { addCopiesHandler, getArchivedBooks, updateCopyStatusHandler } from "../controllers/catalogController.js";

const router = Router();
const shelfManage = requirePermission("SHELF_MANAGE");
const catalogManage = requirePermission("CATALOG_MANAGE");

// The landing page shows a few real covers before anyone signs in.
router.get("/covers", getPublicCovers);
// Cover image bytes (the files stay private on Drive); before authMiddleware so <img> works.
router.get("/:id/cover", validateBookId, getBookCover);

router.use(authMiddleware);

// Public catalog reads (any authenticated user)
router.get("/", validateBookListQuery, getBooks);
// Top borrowed books — must be before /:id so "top" is not parsed as a book id
router.get("/top", getTopBooks);
// Staff list of archived titles (restore is PATCH /:id with isArchived: false)
router.get("/archived", catalogManage, validateBookListQuery, getArchivedBooks);
// Get books by category ID
router.get("/category/:id", validateBookListQuery, getBooks);
router.get("/:id/copies", validateBookId, getBookCopiesHandler);
router.get("/:id", validateBookId, getBook);

// Staff copy shelf location updates
router.patch("/copies/:copyId/status", catalogManage, validateCopyId, updateCopyStatusHandler);
router.patch("/copies/:copyId/shelf-location", shelfManage, validateCopyId, validateUpdateShelfLocation, updateCopyShelfHandler);
router.patch("/copies/:copyId", shelfManage, validateCopyId, validateUpdateShelfLocation, updateCopyShelfHandler);
router.patch("/:id/shelf-location", shelfManage, validateBookId, validateUpdateShelfLocation, updateBookShelfHandler);

// Staff catalog writes
router.post("/", catalogManage, handleCoverUpload, validateCreateBook, createBookHandler);
router.post("/:id/copies", catalogManage, validateBookId, addCopiesHandler);
router.patch("/:id", catalogManage, validateBookId, handleCoverUpload, validateUpdateBook, updateBookHandler);
router.put("/:id", catalogManage, validateBookId, handleCoverUpload, validateUpdateBook, updateBookHandler);

export default router;
