import { issueDeskCode } from "../utils/deskCode.js";
import { BorrowedBook, BorrowRequest } from "../models/index.js";
import { getStudentDashboardData } from "../services/studentDashboardService.js";

export async function getStudentDashboard(req, res, next) {
  try {
    const data = await getStudentDashboardData(req.user.id);
    return res.status(200).json({ data, ...data });
  } catch (error) {
    return next(error);
  }
}

export async function getDeskCode(req, res, next) {
  try {
    const { requests, loans } = req.query;
    if ((requests === undefined) === (loans === undefined)) {
      return res.status(400).json({ error: "Choose the books to show a code for." });
    }
    const pickup = requests !== undefined;
    const raw = pickup ? requests : loans;
    const parts = typeof raw === "string" ? raw.split(",") : [];
    const ids = parts.every((p) => /^[1-9]\d{0,9}$/.test(p)) ? [...new Set(parts.map(Number))] : [];
    if (ids.length !== parts.length || ids.length < 1 || ids.length > 10) {
      return res.status(400).json({ error: "Pick between 1 and 10 different books." });
    }
    // A loan belongs to the student who made its request.
    const mine = pickup
      ? await BorrowRequest.count({ where: { request_id: ids, user_id: req.user.id, status: "Approved" } })
      : await BorrowedBook.count({
        where: { borrow_id: ids, status: "Borrowed" },
        include: [{ model: BorrowRequest, as: "request", where: { user_id: req.user.id }, attributes: [], required: true }],
      });
    if (mine !== ids.length) {
      return res.status(400).json({ error: pickup ? "One of the books is not ready for pickup." : "One of the books is not on loan to you." });
    }
    return res.status(200).json({ data: issueDeskCode(req.user.id, pickup ? "PICKUP" : "RETURN", ids) });
  } catch (error) {
    return next(error);
  }
}
