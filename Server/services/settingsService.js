// Server/services/settingsService.js
// Admin-editable borrowing limits. Saved values live in system_settings and are pushed into the
// live bindings of config/libraryRules.js, so every service uses them without restarting.
import { EDITABLE_SETTINGS } from "../config/libraryRules.js";
import { SystemSetting, sequelize } from "../models/index.js";
import { recordAuditEntry } from "./auditLogService.js";

function formatSetting(key, updatedAt) {
  const def = EDITABLE_SETTINGS[key];
  return {
    key,
    value: def.get(),
    valueType: "NUMBER",
    description: def.description,
    min: def.min,
    max: def.max,
    updatedAt: updatedAt ? new Date(updatedAt).toISOString() : null,
  };
}

/** Reads saved settings into memory. Run at start-up and periodically (several server processes). */
export async function loadSettings() {
  const rows = await SystemSetting.findAll();
  for (const row of rows) {
    const def = EDITABLE_SETTINGS[row.key];
    const value = Number(row.value);
    if (def && Number.isInteger(value) && value >= def.min && value <= def.max) def.set(value);
  }
  return rows;
}

export async function listSettings() {
  const rows = await loadSettings();
  const updatedAt = new Map(rows.map((row) => [row.key, row.updated_at]));
  return Object.keys(EDITABLE_SETTINGS).map((key) => formatSetting(key, updatedAt.get(key)));
}

export async function updateSetting({ key, value, actorId }) {
  const def = EDITABLE_SETTINGS[key];
  if (!def) {
    const error = new Error("We could not find that setting.");
    error.status = 404;
    throw error;
  }
  const next = Number(value);
  if (!Number.isInteger(next) || next < def.min || next > def.max) {
    const error = new Error(`Enter a whole number from ${def.min} to ${def.max}.`);
    error.status = 422;
    throw error;
  }
  const previous = def.get();
  const now = new Date();
  await sequelize.transaction(async (transaction) => {
    await SystemSetting.upsert({ key, value: next, updated_by: actorId, updated_at: now }, { transaction });
    await recordAuditEntry({
      actorUserId: actorId, action: "SETTING_UPDATED", entityTable: "system_settings", entityId: key,
      summary: `Changed ${key} from ${previous} to ${next}.`, oldValues: { value: previous }, newValues: { value: next }, transaction,
    });
  });
  def.set(next);
  return formatSetting(key, now);
}
