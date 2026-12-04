// Server/controllers/suspensionController.js
import { createSuspension, liftSuspension, listSuspensions } from "../services/suspensionService.js";

function positiveId(value) {
  return /^\d+$/.test(String(value)) && Number(value) > 0 ? String(value) : null;
}

function badId(res) {
  return res.status(400).json({ error: "A valid numeric id is required." });
}

/** POST /api/admin/users/:id/suspensions { reason, endDate? } */
export async function createSuspensionHandler(req, res, next) {
  try {
    const userId = positiveId(req.params.id);
    if (!userId) return badId(res);
    const data = await createSuspension({
      userId, actorId: req.user.id, reason: req.body?.reason, endDate: req.body?.endDate ?? req.body?.end_date,
    });
    return res.status(201).json({ data });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/admin/users/:id/suspensions */
export async function listUserSuspensionsHandler(req, res, next) {
  try {
    const userId = positiveId(req.params.id);
    if (!userId) return badId(res);
    return res.status(200).json({ data: await listSuspensions({ userId }) });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/admin/suspensions: every Active suspension. */
export async function listActiveSuspensionsHandler(req, res, next) {
  try {
    return res.status(200).json({ data: await listSuspensions() });
  } catch (error) {
    return next(error);
  }
}

/** POST /api/admin/suspensions/:id/lift { remarks? } */
export async function liftSuspensionHandler(req, res, next) {
  try {
    const suspensionId = positiveId(req.params.id);
    if (!suspensionId) return badId(res);
    const data = await liftSuspension({ suspensionId, actorId: req.user.id, remarks: req.body?.remarks });
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}
