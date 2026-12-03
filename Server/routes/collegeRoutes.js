// Server/routes/collegeRoutes.js
import { Router } from "express";
import { College, Course } from "../models/index.js";

const router = Router();

// GET /api/colleges -> public list of colleges with their courses (signup form dropdowns)
router.get("/", async (_req, res, next) => {
  try {
    const colleges = await College.findAll({
      include: [{ model: Course, as: "courses", attributes: ["course_id", "name"] }],
      order: [["name", "ASC"], [{ model: Course, as: "courses" }, "name", "ASC"]],
    });
    return res.status(200).json({
      data: colleges.map((c) => ({
        id: String(c.college_id),
        name: c.name,
        courses: c.courses.map((x) => ({ id: String(x.course_id), name: x.name })),
      })),
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
