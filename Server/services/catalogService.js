// Server/services/catalogService.js
// Staff catalog maintenance: copies (add, condition/status), authors and category rename/delete.
import { Op } from "sequelize";
import { Author, Book, BookCopy, Category, sequelize } from "../models/index.js";
import withActor from "../utils/withActor.js";
import { recordAuditEntry } from "./auditLogService.js";
import { BorrowFlowError } from "./borrowFlowService.js";
import { resolveShelfName } from "./shelfService.js";
import { processNextInReservationQueue } from "./reservationService.js";

export const MAX_COPIES_PER_ADD = 50;
// book_copies.chk_copy_condition allows only these two.
const COPY_CONDITIONS = ["Good", "Damaged"];
// Reserved and Borrowed belong to circulation; Withdrawn is permanent.
const STAFF_COPY_STATUSES = ["Available", "Maintenance", "Withdrawn"];
const LOCKED_COPY_STATUSES = ["Reserved", "Borrowed", "Withdrawn"];

/** Matches a value case-insensitively against a list and returns the list's spelling. */
function pick(list, value) {
  if (typeof value !== "string") return null;
  return list.find((item) => item.toLowerCase() === value.trim().toLowerCase()) ?? null;
}

/**
 * Next `count` accession numbers for a book, in the format book creation has always used.
 * Locks the book row so two concurrent adds cannot pick the same sequence numbers; the
 * sequence continues from the copy count (copies are never deleted, so it only grows).
 */
export async function nextAccessionNumbers(bookId, count, transaction) {
  await Book.findByPk(bookId, { transaction, lock: transaction.LOCK.UPDATE, attributes: ["book_id"] });
  const existing = await BookCopy.count({ where: { book_id: bookId }, transaction });
  const stamp = Date.now().toString().slice(-6);
  return Array.from({ length: count }, (_, i) => `ACC-${bookId}-${stamp}-${existing + i + 1}`);
}

function formatCopy(copy) {
  return {
    id: copy.copy_id,
    copyId: copy.copy_id,
    bookId: copy.book_id,
    accessionNo: copy.accession_no,
    conditionStatus: copy.condition_status,
    status: copy.status,
    shelfLocation: copy.shelf_location,
  };
}

/** Runs after commit: a queue failure must not turn a saved catalog change into an error. */
async function serveQueue(bookId) {
  try {
    await processNextInReservationQueue(bookId);
  } catch (error) {
    console.error(`[catalog] reservation queue for book ${bookId} failed:`, error);
  }
}

export async function addCopies(bookId, { count = 1, condition, shelfLocation } = {}, actorUserId) {
  const total = Number(count);
  if (!Number.isInteger(total) || total < 1 || total > MAX_COPIES_PER_ADD) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", `Copies to add must be a whole number from 1 to ${MAX_COPIES_PER_ADD}.`);
  }
  const conditionStatus = condition === undefined ? "Good" : pick(COPY_CONDITIONS, condition);
  if (!conditionStatus) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", `Condition must be one of ${COPY_CONDITIONS.join(", ")}.`);
  }

  const book = await Book.findByPk(bookId);
  if (!book) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that book.");

  const copies = await withActor(actorUserId, async (transaction) => {
    const shelf = await resolveShelfName(shelfLocation, transaction);
    const numbers = await nextAccessionNumbers(bookId, total, transaction);
    const taken = await BookCopy.count({ where: { accession_no: numbers }, transaction });
    if (taken) throw new BorrowFlowError(409, "CONFLICT", "Those accession numbers are already in use. Try again.");
    const created = await BookCopy.bulkCreate(numbers.map((accession_no) => ({
      book_id: bookId, accession_no, condition_status: conditionStatus, status: "Available", shelf_location: shelf,
    })), { transaction, returning: true });
    await recordAuditEntry({
      actorUserId, action: "COPIES_ADDED", entityTable: "books", entityId: bookId,
      summary: `Added ${total} cop${total === 1 ? "y" : "ies"} to "${book.title}": ${numbers.join(", ")}.`,
      newValues: { accessionNumbers: numbers, condition: conditionStatus }, transaction,
    });
    return created;
  });

  await serveQueue(bookId);
  return copies.map(formatCopy);
}

export async function updateCopyStatus(copyId, { status, condition } = {}, actorUserId) {
  const nextStatus = status === undefined ? undefined : pick(STAFF_COPY_STATUSES, status);
  const nextCondition = condition === undefined ? undefined : pick(COPY_CONDITIONS, condition);
  if (status !== undefined && !nextStatus) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", `Status must be one of ${STAFF_COPY_STATUSES.join(", ")}.`);
  }
  if (condition !== undefined && !nextCondition) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", `Condition must be one of ${COPY_CONDITIONS.join(", ")}.`);
  }
  if (!nextStatus && !nextCondition) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", "Send a status or a condition to change.");
  }

  const { copy, before } = await withActor(actorUserId, async (transaction) => {
    const row = await BookCopy.findByPk(copyId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that copy.");
    if (LOCKED_COPY_STATUSES.includes(row.status)) {
      throw new BorrowFlowError(409, "INVALID_STATE", row.status === "Withdrawn"
        ? "This copy was withdrawn. Withdrawal is permanent."
        : `This copy is ${row.status.toLowerCase()}. It changes only through handover, returns or cancellation.`);
    }
    const old = { status: row.status, condition: row.condition_status };
    await row.update({
      ...(nextStatus ? { status: nextStatus } : {}),
      ...(nextCondition ? { condition_status: nextCondition } : {}),
    }, { transaction });
    await recordAuditEntry({
      actorUserId,
      action: nextStatus === "Withdrawn" && old.status !== "Withdrawn" ? "COPY_WITHDRAWN" : "COPY_UPDATED",
      entityTable: "book_copies", entityId: row.copy_id,
      summary: `Copy ${row.accession_no}: ${old.status}/${old.condition} -> ${row.status}/${row.condition_status}.`,
      oldValues: old, newValues: { status: row.status, condition: row.condition_status }, transaction,
    });
    return { copy: row, before: old };
  });

  if (copy.status === "Available" && before.status !== "Available") await serveQueue(copy.book_id);
  return formatCopy(await BookCopy.findByPk(copy.copy_id));
}

// ---------- authors ----------

function authorFields({ name, firstName, lastName, first_name, last_name, biography } = {}) {
  let first = firstName ?? first_name;
  let last = lastName ?? last_name;
  if (first === undefined && last === undefined && typeof name === "string") {
    // One "name" field (the client form): the last word is the surname.
    const parts = name.trim().split(/\s+/).filter(Boolean);
    last = parts.length > 1 ? parts.pop() : "";
    first = parts.join(" ");
  }
  first = typeof first === "string" ? first.trim() : "";
  last = typeof last === "string" ? last.trim() : "";
  if (!first && !last) throw new BorrowFlowError(400, "VALIDATION_ERROR", "Author name is required.");
  if (first.length > 100 || last.length > 100) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", "Author first and last name must not exceed 100 characters each.");
  }
  const fields = { first_name: first, last_name: last };
  if (biography !== undefined) fields.biography = typeof biography === "string" && biography.trim() ? biography.trim() : null;
  return fields;
}

function formatAuthor(a) {
  return {
    id: String(a.author_id), authorId: a.author_id,
    name: `${a.first_name || ""} ${a.last_name || ""}`.trim(),
    firstName: a.first_name, lastName: a.last_name, biography: a.biography ?? null,
  };
}

/**
 * The author typed in the book form: an existing author with the same name (case and spacing
 * ignored), or a new one. Runs in the caller's transaction so a failed book save adds no author.
 */
export async function findOrCreateAuthorByName(name, actorUserId, transaction) {
  const fields = authorFields({ name: typeof name === "string" ? name : "" });
  const fullName = `${fields.first_name} ${fields.last_name}`.trim().replace(/\s+/g, " ").toLowerCase();
  const stored = sequelize.fn("lower", sequelize.fn("regexp_replace",
    sequelize.fn("trim", sequelize.fn("concat_ws", " ", sequelize.col("first_name"), sequelize.col("last_name"))), "\\s+", " ", "g"));
  const existing = await Author.findOne({ where: sequelize.where(stored, fullName), order: [["author_id", "ASC"]], transaction });
  if (existing) return existing.author_id;
  const row = await Author.create(fields, { transaction });
  await recordAuditEntry({ actorUserId, action: "AUTHOR_CREATED", entityTable: "authors", entityId: row.author_id, summary: `Created author "${formatAuthor(row).name}".`, transaction });
  return row.author_id;
}

// The unique name index (migration 20261223) refuses a second author with the same name.
function duplicateAuthorName(error) {
  if (error?.name !== "SequelizeUniqueConstraintError") return error;
  return new BorrowFlowError(409, "CONFLICT", "An author with this name already exists.");
}

export async function createAuthor(payload, actorUserId) {
  const fields = authorFields(payload);
  const author = await withActor(actorUserId, async (transaction) => {
    const row = await Author.create(fields, { transaction });
    await recordAuditEntry({ actorUserId, action: "AUTHOR_CREATED", entityTable: "authors", entityId: row.author_id, summary: `Created author "${formatAuthor(row).name}".`, transaction });
    return row;
  }).catch((error) => { throw duplicateAuthorName(error); });
  return formatAuthor(author);
}

export async function updateAuthor(authorId, payload, actorUserId) {
  const fields = authorFields(payload);
  const author = await withActor(actorUserId, async (transaction) => {
    const row = await Author.findByPk(authorId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that author.");
    const oldName = formatAuthor(row).name;
    await row.update(fields, { transaction });
    await recordAuditEntry({ actorUserId, action: "AUTHOR_UPDATED", entityTable: "authors", entityId: row.author_id, summary: `Renamed author "${oldName}" to "${formatAuthor(row).name}".`, oldValues: { name: oldName }, transaction });
    return row;
  }).catch((error) => { throw duplicateAuthorName(error); });
  return formatAuthor(author);
}

export async function deleteAuthor(authorId, actorUserId) {
  await withActor(actorUserId, async (transaction) => {
    const row = await Author.findByPk(authorId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that author.");
    // Archived titles count too: books.author_id is NOT NULL, so they would block restore.
    const books = await Book.count({ where: { author_id: authorId }, transaction });
    if (books) {
      throw new BorrowFlowError(409, "IN_USE", `This author is linked to ${books} book${books === 1 ? "" : "s"} (archived ones included). Change those books' author first.`);
    }
    await row.destroy({ transaction });
    await recordAuditEntry({ actorUserId, action: "AUTHOR_DELETED", entityTable: "authors", entityId: authorId, summary: `Deleted author "${formatAuthor(row).name}".`, transaction });
  });
}

// ---------- categories ----------

export async function updateCategory(categoryId, payload, actorUserId) {
  const name = String(payload?.name ?? payload?.category_name ?? "").trim();
  if (!name) throw new BorrowFlowError(400, "VALIDATION_ERROR", "Category name is required.");
  if (name.length > 100) throw new BorrowFlowError(400, "VALIDATION_ERROR", "Category name must not exceed 100 characters.");

  const category = await withActor(actorUserId, async (transaction) => {
    const row = await Category.findByPk(categoryId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that category.");
    const duplicate = await Category.findOne({
      where: {
        category_id: { [Op.ne]: categoryId },
        [Op.and]: sequelize.where(sequelize.fn("LOWER", sequelize.col("category_name")), name.toLowerCase()),
      },
      transaction,
    });
    if (duplicate) throw new BorrowFlowError(409, "CONFLICT", "A category with this name already exists.");
    const oldName = row.category_name;
    await row.update({
      category_name: name,
      ...(payload?.description !== undefined ? { description: payload.description ? String(payload.description).trim() || null : null } : {}),
    }, { transaction });
    await recordAuditEntry({ actorUserId, action: "CATEGORY_UPDATED", entityTable: "categories", entityId: categoryId, summary: `Renamed category "${oldName}" to "${name}".`, oldValues: { name: oldName }, transaction });
    return row;
  });
  return {
    id: String(category.category_id), categoryId: category.category_id, category_id: category.category_id,
    name: category.category_name, category_name: category.category_name, description: category.description || null,
  };
}

export async function deleteCategory(categoryId, actorUserId) {
  await withActor(actorUserId, async (transaction) => {
    const row = await Category.findByPk(categoryId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that category.");
    // Archived titles count too: books.category_id is NOT NULL, so they would block restore.
    const books = await Book.count({ where: { category_id: categoryId }, transaction });
    if (books) {
      throw new BorrowFlowError(409, "IN_USE", `This category is used by ${books} book${books === 1 ? "" : "s"} (archived ones included). Move those books to another category first.`);
    }
    await row.destroy({ transaction });
    await recordAuditEntry({ actorUserId, action: "CATEGORY_DELETED", entityTable: "categories", entityId: categoryId, summary: `Deleted category "${row.category_name}".`, transaction });
  });
}
