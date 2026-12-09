// Server/routes/shelfLocatorRoutes.js
import { Router } from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import { requirePermission } from "../middleware/roleMiddleware.js";
import {
  addShelfHandler,
  bulkUpdateShelfHandler,
  deleteShelfHandler,
  renameShelfHandler,
  getBookCopiesHandler,
  listDistinctShelvesHandler,
  searchBooksHandler,
  searchCopiesHandler,
  updateBookShelfHandler,
  updateCopyShelfHandler,
} from "../controllers/shelfLocatorController.js";
import {
  validateBookIdParam,
  validateBulkShelfLocation,
  validateCopyId,
  validateShelfId,
  validateShelfSearchQuery,
  validateUpdateShelfLocation,
} from "../validators/shelfLocatorValidator.js";

const router = Router();
const staffOnly = requirePermission("SHELF_MANAGE");

router.use(authMiddleware);

// --- READS (All Authenticated Users) ---

// 1. Search book copies with shelf locations
router.get("/", validateShelfSearchQuery, searchCopiesHandler);
router.get("/copies", validateShelfSearchQuery, searchCopiesHandler);

// 2. Search books with their copies & shelf locations
router.get("/books", validateShelfSearchQuery, searchBooksHandler);

// 3. The shelf list (empty shelves too) with copy counts & stats
router.get("/shelves", listDistinctShelvesHandler);

// 4. Get all copies and shelf locations for a specific book
router.get("/books/:bookId/copies", validateBookIdParam, getBookCopiesHandler);
router.get("/books/:id/copies", validateBookIdParam, getBookCopiesHandler);

// --- WRITES (Librarian & Admin Only) ---

// 5. Update shelf location of a single copy
router.patch("/copies/:copyId", staffOnly, validateCopyId, validateUpdateShelfLocation, updateCopyShelfHandler);
router.put("/copies/:copyId", staffOnly, validateCopyId, validateUpdateShelfLocation, updateCopyShelfHandler);

// 6. Bulk update shelf location for multiple copies or an entire book
router.patch("/bulk", staffOnly, validateBulkShelfLocation, bulkUpdateShelfHandler);
router.post("/bulk", staffOnly, validateBulkShelfLocation, bulkUpdateShelfHandler);

// 7. Update shelf location for all copies of a specific book
router.patch("/books/:bookId", staffOnly, validateBookIdParam, validateUpdateShelfLocation, updateBookShelfHandler);

// 8. Manage the shelf list
router.post("/shelves", staffOnly, addShelfHandler);
router.patch("/shelves/:id", staffOnly, validateShelfId, renameShelfHandler);
router.delete("/shelves/:id", staffOnly, validateShelfId, deleteShelfHandler);

export default router;
