import { issueDeskCode } from "../utils/deskCode.js";
import { BorrowRequest } from "../models/index.js";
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
    const raw = req.query.requests;
    if (raw === undefined) return res.status(200).json({ data: issueDeskCode(req.user.id) });

    const parts = typeof raw === "string" ? raw.split(",") : [];
    const ids = parts.every((p) => /^[1-9]\d{0,9}$/.test(p)) ? [...new Set(parts.map(Number))] : [];
    if (ids.length !== parts.length || ids.length < 2 || ids.length > 10) {
      return res.status(400).json({ error: "Pick between 2 and 10 different books." });
    }
    const ready = await BorrowRequest.count({ where: { request_id: ids, user_id: req.user.id, status: "Approved" } });
    if (ready !== ids.length) {
      return res.status(400).json({ error: "One of the picked books is not ready for pickup." });
    }
    return res.status(200).json({ data: issueDeskCode(req.user.id, Date.now(), ids) });
  } catch (error) {
    return next(error);
  }
}
