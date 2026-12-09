// Server/controllers/librarianApplicationController.js
import { ApplicationError } from "../services/librarianApplicationService.js";
import * as service from "../services/librarianApplicationService.js";

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    return res.status(status).json(await work(req));
  } catch (error) {
    if (error instanceof ApplicationError) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
};

export const applyHandler = handle((req) => service.applyForLibrarian(req.user.id, req.body?.note), 201);
export const mineHandler = handle((req) => service.getMyApplication(req.user.id));
export const listHandler = handle((req) => service.listApplications(req.query));
export const approveHandler = handle((req) => service.approveApplication(req.params.id, req.body?.roleCode, req.user.id));
export const rejectHandler = handle((req) => service.rejectApplication(req.params.id, req.body?.reason, req.user.id));
