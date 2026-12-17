import { Op } from "sequelize";
import { Student, User, AcademicTerm, StudentVerification, BorrowedBook, Reservation, Penalty } from "../models/index.js";
import {
  getBooksToReleaseList,
  getStaffDashboardAnalytics,
  getStaffDashboardData,
} from "../services/staffDashboardService.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import { readDeskCodeDetails } from "../utils/deskCode.js";
import { daysBetween, todayInLibraryTz } from "../utils/libraryDate.js";

export async function getStaffDashboard(req, res, next) {
  try {
    const data = await getStaffDashboardData(req.user.id);
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}

export async function getStaffAnalytics(req, res, next) {
  try {
    const data = await getStaffDashboardAnalytics();
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}

export async function getBooksToRelease(req, res, next) {
  try {
    const { search } = req.query;
    const data = await getBooksToReleaseList({ search });
    return res.status(200).json({ data });
  } catch (error) {
    return next(error);
  }
}

function studentRow(s) {
  const u = s.user;
  return {
    id: String(s.user_id),
    studentNumber: s.student_number,
    firstName: u.first_name,
    lastName: u.last_name,
    program: s.course || s.college || null,
    email: u.email,
    accountStatus: u.status === "Active" ? "ACTIVE" : u.status === "Suspended" ? "SUSPENDED" : "DISABLED",
  };
}

/**
 * GET /api/staff/students
 * Staff circulation student search and lookup
 */
export async function listStaffStudents(req, res, next) {
  try {
    const { search } = req.query;
    const where = {};
    const userWhere = { role: "Student" };

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      where[Op.or] = [
        { student_number: { [Op.iLike]: term } },
        { "$user.first_name$": { [Op.iLike]: term } },
        { "$user.last_name$": { [Op.iLike]: term } },
        { "$user.email$": { [Op.iLike]: term } },
      ];
    }

    const students = await Student.findAll({
      where,
      include: [
        {
          model: User,
          as: "user",
          where: userWhere,
          attributes: ["user_id", "email", "first_name", "last_name", "status"],
        },
      ],
      order: [["user", "last_name", "ASC"]],
    });

    const rows = students.map(studentRow);

    return res.status(200).json(rows);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/staff/students/:studentId/penalty-check
 * Staff circulation penalty & eligibility check for a student
 */
export async function getStaffStudentPenaltyCheck(req, res, next) {
  try {
    const studentId = req.params.studentId;
    const student = await Student.findOne({
      where: {
        [Op.or]: [
          { user_id: studentId },
          { student_number: studentId },
        ],
      },
      include: [{ model: User, as: "user" }],
    });

    if (!student || !student.user) {
      return res.status(404).json({ error: "We could not find that student." });
    }

    const user = student.user;
    const userId = user.user_id;

    const [eligibility, activeVerification, openLoans, openReservations, unpaidPenalties] = await Promise.all([
      checkBorrowEligibility(userId),
      StudentVerification.findOne({
        where: { user_id: userId, status: "Approved" },
      }),
      BorrowedBook.findAll({
        where: { status: "Borrowed" },
        include: [{
          model: BorrowedBook.associations.request?.target || BorrowedBook,
          as: "request",
          where: { user_id: userId },
          required: true,
        }],
      }).catch(() => []),
      Reservation.findAll({
        where: { user_id: userId, status: ["Waiting", "Ready"] },
      }).catch(() => []),
      Penalty.findAll({
        where: { status: "Unpaid" },
        include: [{
          model: BorrowedBook,
          as: "borrow",
          include: [{
            model: BorrowedBook.associations.request?.target || BorrowedBook,
            as: "request",
            where: { user_id: userId },
            required: true,
          }],
          required: true,
        }],
      }).catch(() => []),
    ]);

    const corStatus = activeVerification ? "APPROVED" : "NONE";
    const accountStatus = user.status === "Active" ? "ACTIVE" : user.status === "Suspended" ? "SUSPENDED" : "DISABLED";

    const penaltyCheck = {
      studentId: String(student.user_id),
      checkedAt: new Date().toISOString(),
      eligible: eligibility.eligible,
      accountStatus,
      emailVerified: user.email_verified,
      corStatus,
      activeCommitmentCount: openLoans.length + openReservations.length,
      reasons: eligibility.reasons.map((r) => ({
        code: r.code,
        message: r.message,
        blocking: true,
      })),
      overdueLoans: openLoans
        .filter((l) => l.due_date && String(l.due_date).slice(0, 10) < todayInLibraryTz())
        .map((l) => ({
          loanId: String(l.borrow_id),
          bookTitle: l.book?.title || "Borrowed book",
          dueAt: l.due_date ? l.due_date.toISOString() : "",
          daysOverdue: Math.max(0, daysBetween(l.due_date, todayInLibraryTz())),
        })),
      unpaidFines: unpaidPenalties.map((p) => ({
        fineId: String(p.penalty_id),
        fineType: p.penalty_type,
        fineTypeLabel: p.penalty_type === "DAMAGE_MINOR" ? "Minor damage" : p.penalty_type === "DAMAGE_MAJOR" ? "Major damage" : "Lost book",
        balance: Number(p.balance),
      })),
    };

    return res.status(200).json(penaltyCheck);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/staff/desk-code/:code
 * Resolves the signed code a student shows at the desk to that student's row.
 */
export async function getStudentByDeskCode(req, res, next) {
  try {
    const details = readDeskCodeDetails(req.params.code);
    const userId = details?.userId;
    const student = userId && await Student.findOne({
      where: { user_id: userId },
      include: [{ model: User, as: "user", where: { role: "Student" }, attributes: ["user_id", "email", "first_name", "last_name", "status"] }],
    });
    if (!student) {
      return res.status(404).json({
        error: "This code is not valid or has expired. Ask the student to open their library code again.",
        code: "DESK_CODE_INVALID",
      });
    }
    return res.status(200).json({ data: {
      ...studentRow(student),
      kind: details.kind,
      requestIds: details.kind === "PICKUP" ? details.ids.map(String) : null,
      loanIds: details.kind === "RETURN" ? details.ids.map(String) : null,
    } });
  } catch (error) {
    return next(error);
  }
}
