// Server/controllers/bookController.js
import {
  createBook,
  createCategory,
  getBookDetails,
  getTopBorrowedBooks,
  listAllAuthors,
  listAllCategories,
  listBooks,
  updateBookDetails,
} from "../services/bookService.js";
import { BorrowFlowError } from "../services/borrowFlowService.js";
import { hasStaffAccess } from "../services/rbacService.js";
import { loadAccess } from "../middleware/roleMiddleware.js";
import { Op } from "sequelize";
import { Author, Book } from "../models/index.js";
import { deleteFromDrive, downloadFromDrive, parseDriveRef, toDriveRef, uploadToDrive } from "../utils/driveStorage.js";
import { detectFileSignature } from "../utils/fileStorage.js";
import { OWN_COVER_PATH, toCoverUrl } from "../utils/coverUrl.js";
import crypto from "node:crypto";

const COVER_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// Checks the file with the same checks and messages as before, then stores it on Drive and returns "drive:<id>".
async function uploadCover(file, bookId) {
  const { buffer } = file;
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) throw badRequest("No image buffer provided.");
  if (buffer.length > 5 * 1024 * 1024) throw badRequest("Cover image exceeds maximum allowed size of 5MB.");
  const sig = detectFileSignature(buffer);
  if (!sig || !COVER_TYPES.has(sig.mimeType)) {
    throw badRequest("Invalid file content. Only JPEG, PNG, and WebP images are allowed.");
  }
  const name = `cover_${bookId}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${sig.ext}`;
  return toDriveRef(await uploadToDrive({ buffer, name, mimeType: sig.mimeType, folder: "Covers" }));
}

async function dropDriveCover(ref) {
  const id = parseDriveRef(ref);
  if (id) await deleteFromDrive(id);
}

// The edit form sends back the cover URL it was given: that means "unchanged".
function stripOwnCoverUrl(body) {
  for (const key of ["coverImageUrl", "cover_image"]) {
    if (typeof body[key] === "string" && OWN_COVER_PATH.test(body[key])) delete body[key];
  }
}

function normalizeFormPayload(body) {
  if (!body || typeof body !== "object") return;

  if (typeof body.authorIds === "string") {
    try {
      body.authorIds = JSON.parse(body.authorIds);
    } catch (_) {
      body.authorIds = body.authorIds
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (isNaN(Number(s)) ? s : Number(s)));
    }
  }

  if (body.initialCopies !== undefined && typeof body.initialCopies === "string") {
    const num = Number(body.initialCopies);
    if (!isNaN(num)) body.initialCopies = num;
  }
}

export async function getBooks(req, res, next) {
  try {
    const result = await listBooks(req.bookQuery);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getBook(req, res, next) {
  try {
    const isStaff = hasStaffAccess(await loadAccess(req));
    const book = await getBookDetails(req.resourceId, isStaff);
    if (!book) return res.status(404).json({ error: "Active book not found." });
    return res.status(200).json({
      data: book,
      book,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/books/covers (no sign-in): a few real covers for the public landing page.
 * Only title, author and cover leave the server; nothing about copies or borrowers.
 */
export async function getPublicCovers(_req, res, next) {
  try {
    const rows = await Book.findAll({
      where: { status: "Active", cover_image: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: "" }] } },
      attributes: ["book_id", "title", "cover_image"],
      include: [{ model: Author, as: "author", attributes: ["first_name", "last_name"] }],
      order: [["book_id", "DESC"]],
      limit: 8,
    });
    const data = rows.map((b) => ({
      id: String(b.book_id),
      title: b.title,
      author: b.author ? `${b.author.first_name} ${b.author.last_name}`.trim() : null,
      coverUrl: toCoverUrl(b.book_id, b.cover_image),
    }));
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/books/:id/cover (no sign-in): streams a Drive cover; archived books still serve theirs. */
export async function getBookCover(req, res, next) {
  try {
    const book = await Book.findByPk(req.resourceId, { attributes: ["book_id", "cover_image"] });
    const fileId = parseDriveRef(book?.cover_image);
    if (!fileId) return res.status(404).json({ error: "Cover not found." });
    const buffer = await downloadFromDrive(fileId);
    const sig = buffer && detectFileSignature(buffer);
    if (!sig || !COVER_TYPES.has(sig.mimeType)) return res.status(404).json({ error: "Cover not found." });
    res.set({
      "Content-Type": sig.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return res.status(200).end(buffer);
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function getTopBooks(req, res, next) {
  try {
    const rawLimit = req.query.limit;
    let topLimit = 10;
    if (rawLimit !== undefined && rawLimit !== "") {
      topLimit = Number(rawLimit);
      if (!Number.isInteger(topLimit) || topLimit < 1 || topLimit > 50) {
        return res.status(400).json({ error: "limit must be an integer from 1 to 50." });
      }
    }
    const books = await getTopBorrowedBooks(topLimit);
    return res.status(200).json({
      data: books,
      books,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createBookHandler(req, res, next) {
  let uploadedUrl = null;
  try {
    normalizeFormPayload(req.body);
    stripOwnCoverUrl(req.body);

    if (req.file) {
      uploadedUrl = await uploadCover(req.file, "new");
      req.body.coverImageUrl = uploadedUrl;
    }

    const book = await createBook(req.body, req.user?.id);
    return res.status(201).json({
      message: "Book created successfully.",
      data: book,
      book,
    });
  } catch (error) {
    // The book wasn't saved, so the cover just uploaded belongs to nothing.
    if (uploadedUrl) await dropDriveCover(uploadedUrl);
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    if (error?.status) {
      return res.status(error.status).json({
        code: error.code || "STORAGE_ERROR",
        message: error.message,
        error: error.message,
      });
    }
    return next(error);
  }
}

export async function updateBookHandler(req, res, next) {
  let uploadedUrl = null;
  try {
    normalizeFormPayload(req.body);
    stripOwnCoverUrl(req.body);

    const existing = await Book.findByPk(req.resourceId, { attributes: ["cover_image"] });
    const oldCover = existing?.cover_image ?? null;
    if (req.file) {
      uploadedUrl = await uploadCover(req.file, req.resourceId);
      req.body.coverImageUrl = uploadedUrl;
    }

    const book = await updateBookDetails(req.resourceId, req.body, req.user?.id);
    // Only drop the old cover once the book no longer points at it.
    const now = await Book.findByPk(req.resourceId, { attributes: ["cover_image"] });
    if (oldCover && oldCover !== now?.cover_image) await dropDriveCover(oldCover);
    return res.status(200).json({
      message: "Book updated successfully.",
      data: book,
      book,
    });
  } catch (error) {
    if (uploadedUrl) await dropDriveCover(uploadedUrl);
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    if (error?.status) {
      return res.status(error.status).json({
        code: error.code || "STORAGE_ERROR",
        message: error.message,
        error: error.message,
      });
    }
    return next(error);
  }
}

export async function getCategoriesHandler(req, res, next) {
  try {
    const categories = await listAllCategories();
    return res.status(200).json({
      data: categories,
      categories,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createCategoryHandler(req, res, next) {
  try {
    const payload = req.cleanCategoryBody || req.body;
    const category = await createCategory(payload, req.user?.id);
    return res.status(201).json({
      message: "Category created successfully.",
      data: category,
      category,
    });
  } catch (error) {
    if (error instanceof BorrowFlowError) {
      return res.status(error.status).json({
        code: error.code,
        message: error.message,
        error: error.message,
      });
    }
    if (error?.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        code: "CONFLICT",
        message: "A category with this name already exists.",
        error: "A category with this name already exists.",
      });
    }
    return next(error);
  }
}

export async function getAuthorsHandler(req, res, next) {
  try {
    const authors = await listAllAuthors();
    return res.status(200).json({
      data: authors,
      authors,
    });
  } catch (error) {
    return next(error);
  }
}

