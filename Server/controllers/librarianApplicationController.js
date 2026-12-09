// Server/controllers/librarianApplicationController.js
import { SignupError } from "../services/signupService.js";
import * as service from "../services/librarianApplicationService.js";

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    return res.status(status).json(await work(req));
  } catch (error) {
    if (error instanceof SignupError) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
};

export const applyHandler = handle((req) => service.applyAsLibrarian(req.body ?? {}));
export const resendHandler = handle((req) => service.resendApplicationCode(req.body?.email));
export const verifyHandler = handle((req) => {
  const { email, code } = req.body ?? {};
  if (!email || !code) throw new SignupError(400, "Email and code are required.");
  return service.verifyApplication(email, code);
}, 201);
export const listHandler = handle((req) => service.listApplications(req.query));
export const approveHandler = handle((req) => service.approveApplication(req.params.id, req.body?.roleCode, req.user.id));
export const rejectHandler = handle((req) => service.rejectApplication(req.params.id, req.body?.reason, req.user.id));
