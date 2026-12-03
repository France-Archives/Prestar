// Server/controllers/rbacController.js
import {
  createRole, deleteRole, listPermissions, listRoles, setUserRoles, updateRole,
} from "../services/rbacService.js";
import { listSettings, updateSetting } from "../services/settingsService.js";
import { broadcastNotification, listAllNotificationsForAdmin } from "../services/notificationService.js";

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
};

function positiveId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    const error = new Error("Invalid id.");
    error.status = 400;
    throw error;
  }
  return id;
}

export const getPermissionsHandler = handle(async (req, res) => res.json({ data: await listPermissions() }));
export const getRolesHandler = handle(async (req, res) => res.json({ data: await listRoles() }));
export const createRoleHandler = handle(async (req, res) => res.status(201).json({ data: await createRole(req.body ?? {}, req.user.id) }));
export const updateRoleHandler = handle(async (req, res) => res.json({ data: await updateRole(positiveId(req.params.id), req.body ?? {}, req.user.id) }));
export const deleteRoleHandler = handle(async (req, res) => {
  await deleteRole(positiveId(req.params.id), req.user.id);
  res.status(204).end();
});
export const setUserRolesHandler = handle(async (req, res) => res.json({ data: await setUserRoles(positiveId(req.params.id), req.body?.roles, req.user.id) }));

export const getSettingsHandler = handle(async (req, res) => res.json({ data: await listSettings() }));
export const updateSettingHandler = handle(async (req, res) => res.json({ data: await updateSetting({ key: req.params.key, value: req.body?.value, actorId: req.user.id }) }));

export const getAllNotificationsHandler = handle(async (req, res) => res.json(await listAllNotificationsForAdmin(req.query)));
export const broadcastHandler = handle(async (req, res) => res.json(await broadcastNotification({ ...(req.body ?? {}), actorId: req.user.id })));
