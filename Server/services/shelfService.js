// Server/services/shelfService.js
// The shelf list: add, rename (carries the copies along) and delete-if-empty. book_copies.shelf_location holds the shelf's name.
import { QueryTypes } from "sequelize";
import { Shelf, sequelize } from "../models/index.js";
import withActor from "../utils/withActor.js";
import { recordAuditEntry } from "./auditLogService.js";
import { BorrowFlowError } from "./borrowFlowService.js";

const bad = (message) => new BorrowFlowError(400, "VALIDATION_ERROR", message);
const duplicate = () => new BorrowFlowError(409, "CONFLICT", "A shelf with this name already exists.");

// Same rule as the unique index uq_shelves_name_ci and the copy match: case-insensitive on the trimmed name.
const sameName = (column) => `lower(btrim(${column}))`;

function cleanName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 100) throw bad("Shelf name must be 1 to 100 characters.");
  return name;
}

async function copiesOn(name, transaction) {
  const [row] = await sequelize.query(
    `SELECT COUNT(*)::int AS n FROM book_copies WHERE ${sameName("shelf_location")} = lower(btrim(:name))`,
    { replacements: { name }, type: QueryTypes.SELECT, transaction },
  );
  return row.n;
}

async function nameTaken(name, exceptId, transaction) {
  const [row] = await sequelize.query(
    `SELECT 1 AS hit FROM shelves WHERE ${sameName("name")} = lower(btrim(:name)) AND shelf_id <> :exceptId LIMIT 1`,
    { replacements: { name, exceptId: exceptId ?? 0 }, type: QueryTypes.SELECT, transaction },
  );
  return Boolean(row);
}

/** Every place that sets a copy's shelf calls this: empty clears (null), a listed name returns the list's spelling, anything else is a 400. */
export async function resolveShelfName(value, transaction) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) return null;
  const [row] = await sequelize.query(
    `SELECT name FROM shelves WHERE ${sameName("name")} = lower(btrim(:name)) LIMIT 1`,
    { replacements: { name }, type: QueryTypes.SELECT, transaction },
  );
  if (!row) throw bad("Choose a shelf from the list.");
  return row.name;
}

const format = (shelf, copyCount) => ({ id: Number(shelf.shelf_id), name: shelf.name, copyCount });

export async function addShelf(rawName, actorUserId) {
  const name = cleanName(rawName);
  try {
    return await withActor(actorUserId, async (transaction) => {
      if (await nameTaken(name, null, transaction)) throw duplicate();
      const shelf = await Shelf.create({ name }, { transaction });
      await recordAuditEntry({
        actorUserId, action: "SHELF_ADDED", entityTable: "shelves", entityId: shelf.shelf_id,
        summary: `Added shelf "${name}".`, newValues: { name }, transaction,
      });
      return format(shelf, 0);
    });
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") throw duplicate();
    throw error;
  }
}

export async function renameShelf(shelfId, rawName, actorUserId) {
  const name = cleanName(rawName);
  try {
    return await withActor(actorUserId, async (transaction) => {
      const shelf = await Shelf.findByPk(shelfId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!shelf) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that shelf.");
      if (await nameTaken(name, shelf.shelf_id, transaction)) throw duplicate();
      const oldName = shelf.name;
      await sequelize.query(
        `UPDATE book_copies SET shelf_location = :name WHERE ${sameName("shelf_location")} = lower(btrim(:oldName))`,
        { replacements: { name, oldName }, transaction },
      );
      await shelf.update({ name }, { transaction });
      await recordAuditEntry({
        actorUserId, action: "SHELF_RENAMED", entityTable: "shelves", entityId: shelf.shelf_id,
        summary: `Renamed shelf "${oldName}" to "${name}".`, oldValues: { name: oldName }, newValues: { name }, transaction,
      });
      return format(shelf, await copiesOn(name, transaction));
    });
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") throw duplicate();
    throw error;
  }
}

export async function deleteShelf(shelfId, actorUserId) {
  await withActor(actorUserId, async (transaction) => {
    const shelf = await Shelf.findByPk(shelfId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!shelf) throw new BorrowFlowError(404, "NOT_FOUND", "We could not find that shelf.");
    const n = await copiesOn(shelf.name, transaction);
    if (n > 0) throw new BorrowFlowError(409, "CONFLICT", `Move the ${n} ${n === 1 ? "copy" : "copies"} off this shelf first.`);
    await shelf.destroy({ transaction });
    await recordAuditEntry({
      actorUserId, action: "SHELF_DELETED", entityTable: "shelves", entityId: shelf.shelf_id,
      summary: `Deleted shelf "${shelf.name}".`, oldValues: { name: shelf.name }, transaction,
    });
  });
}

