// Server/controllers/catalogController.js
import {
  addCopies,
  createAuthor,
  deleteAuthor,
  deleteCategory,
  updateAuthor,
  updateCategory,
  updateCopyStatus,
} from "../services/catalogService.js";
import { listBooks } from "../services/bookService.js";
import { BorrowFlowError } from "../services/borrowFlowService.js";

function positiveId(value) {
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

function handle(status, run) {
  return async (req, res, next) => {
    try {
      const data = await run(req);
      if (status === 204) return res.status(204).end();
      return res.status(status).json({ data });
    } catch (error) {
      if (error instanceof BorrowFlowError) {
        return res.status(error.status).json({ code: error.code, message: error.message, error: error.message });
      }
      if (error?.name === "SequelizeUniqueConstraintError") {
        const message = "That value is already in use.";
        return res.status(409).json({ code: "CONFLICT", message, error: message });
      }
      return next(error);
    }
  };
}

/** Rejects a non-numeric :id before the handler runs. */
export function validateIdParam(label) {
  return (req, res, next) => {
    const id = positiveId(req.params.id);
    if (!id) return res.status(400).json({ code: "VALIDATION_ERROR", error: `${label} id must be a positive integer.`, message: `${label} id must be a positive integer.` });
    req.resourceId = id;
    return next();
  };
}

export async function getArchivedBooks(req, res, next) {
  try {
    return res.status(200).json(await listBooks({ ...req.bookQuery, status: "Archived" }));
  } catch (error) {
    return next(error);
  }
}

export const addCopiesHandler = handle(201, (req) => addCopies(req.resourceId, req.body ?? {}, req.user?.id));
export const updateCopyStatusHandler = handle(200, (req) => updateCopyStatus(req.copyId, req.body ?? {}, req.user?.id));
export const createAuthorHandler = handle(201, (req) => createAuthor(req.body ?? {}, req.user?.id));
export const updateAuthorHandler = handle(200, (req) => updateAuthor(req.resourceId, req.body ?? {}, req.user?.id));
export const deleteAuthorHandler = handle(204, (req) => deleteAuthor(req.resourceId, req.user?.id));
export const updateCategoryHandler = handle(200, (req) => updateCategory(req.resourceId, req.body ?? {}, req.user?.id));
export const deleteCategoryHandler = handle(204, (req) => deleteCategory(req.resourceId, req.user?.id));
