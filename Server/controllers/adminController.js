import bcrypt from "bcrypt";
import { Op } from "sequelize";
import {
  AcademicTerm,
  Admin,
  AuditLog,
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Librarian,
  Notification,
  Penalty,
  Reservation,
  Student,
  StudentVerification,
  User,
  sequelize,
} from "../models/index.js";
import { assignRoles } from "../services/rbacService.js";
import withActor from "../utils/withActor.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import { daysBetween, todayInLibraryTz } from "../utils/libraryDate.js";
import { displayProofName } from "../utils/fileStorage.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const namePattern = /^\p{L}[\p{L}\s'.-]*$/u;
const BCRYPT_SALT_ROUNDS = 10;

/** Optional list of RBAC role codes; [] means "default role for the account type". null = invalid. */
function parseRoleCodes(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((code) => typeof code !== "string" || !code.trim())) return null;
  return [...new Set(value.map((code) => code.trim()))];
}

function validateStaffInput(body, role) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const firstName = (body.firstName || body.first_name || "").trim();
  const lastName = (body.lastName || body.last_name || "").trim();
  const employeeNumber = (body.employeeNumber || body.employee_number || "").trim() || null;

  if (!email || !emailPattern.test(email) || email.length > 255) {
    const error = new Error("A valid email address (max 255 characters) is required.");
    error.status = 400;
    throw error;
  }

  if (!password || password.length < 8) {
    const error = new Error("Password must be at least 8 characters long.");
    error.status = 400;
    throw error;
  }

  if (Buffer.byteLength(password, "utf8") > 72) {
    const error = new Error("Password must not exceed 72 bytes.");
    error.status = 400;
    throw error;
  }

  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    const error = new Error("Password must contain at least one letter and one number.");
    error.status = 400;
    throw error;
  }

  if (!firstName || firstName.length > 100 || !namePattern.test(firstName)) {
    const error = new Error("Valid first name is required (letters, spaces, periods, dashes only).");
    error.status = 400;
    throw error;
  }

  if (!lastName || lastName.length > 100 || !namePattern.test(lastName)) {
    const error = new Error("Valid last name is required (letters, spaces, periods, dashes only).");
    error.status = 400;
    throw error;
  }

  if (employeeNumber && employeeNumber.length > 50) {
    const error = new Error("Employee number must not exceed 50 characters.");
    error.status = 400;
    throw error;
  }

  return { email, password, firstName, lastName, employeeNumber };
}

/**
 * POST /api/admin/librarians or POST /api/admin/create-librarian
 * Admin-only: Creates a new Librarian account
 */
export async function createLibrarianAccount(req, res, next) {
  try {
    const { email, password, firstName, lastName, employeeNumber } = validateStaffInput(req.body, "Librarian");
    const roleCodes = parseRoleCodes(req.body?.roles);
    if (roleCodes === null) return res.status(400).json({ error: "roles must be a list of role codes." });

    const result = await withActor(req.user?.id, async (transaction) => {
      const existingUser = await User.findOne({
        where: { email },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (existingUser) {
        const error = new Error("An account with that email already exists.");
        error.status = 409;
        throw error;
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

      const user = await User.create(
        {
          first_name: firstName,
          last_name: lastName,
          email,
          password_hash: passwordHash,
          role: "Librarian",
          status: "Active",
          email_verified: true,
        },
        { transaction },
      );

      await Librarian.create(
        {
          user_id: user.user_id,
          employee_number: employeeNumber,
        },
        { transaction },
      );
      await assignRoles(user.user_id, { accountType: "Librarian", roleCodes, assignedBy: req.user?.id, transaction });

      return {
        id: String(user.user_id),
        userId: String(user.user_id),
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        displayName: `${user.first_name} ${user.last_name}`.trim(),
        role: "Librarian",
        status: user.status,
        employeeNumber,
        roles: roleCodes.length ? roleCodes : ["LIBRARIAN_CIRCULATION"],
        emailVerified: true,
      };
    });

    return res.status(201).json({
      message: "Librarian account created successfully.",
      user: result,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/admin/admins or POST /api/admin/create-admin
 * Admin-only: Creates a new Admin account
 */
export async function createAdminAccount(req, res, next) {
  try {
    const { email, password, firstName, lastName, employeeNumber } = validateStaffInput(req.body, "Admin");
    const roleCodes = parseRoleCodes(req.body?.roles);
    if (roleCodes === null) return res.status(400).json({ error: "roles must be a list of role codes." });

    const result = await withActor(req.user?.id, async (transaction) => {
      const existingUser = await User.findOne({
        where: { email },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (existingUser) {
        const error = new Error("An account with that email already exists.");
        error.status = 409;
        throw error;
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

      const user = await User.create(
        {
          first_name: firstName,
          last_name: lastName,
          email,
          password_hash: passwordHash,
          role: "Admin",
          status: "Active",
          email_verified: true,
        },
        { transaction },
      );

      await Admin.create(
        {
          user_id: user.user_id,
          employee_number: employeeNumber,
        },
        { transaction },
      );
      await assignRoles(user.user_id, { accountType: "Admin", roleCodes, assignedBy: req.user?.id, transaction });

      return {
        id: String(user.user_id),
        userId: String(user.user_id),
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        displayName: `${user.first_name} ${user.last_name}`.trim(),
        role: "Admin",
        status: user.status,
        employeeNumber,
        emailVerified: true,
      };
    });

    return res.status(201).json({
      message: "Admin account created successfully.",
      user: result,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * PATCH /api/admin/users/:id/status
 * Admin-only: Change user status with audit log and self-deactivation guard
 */
export async function updateUserStatusHandler(req, res, next) {
  try {
    const targetUserId = req.params.id;
    if (String(req.user?.id) === String(targetUserId)) {
      const err = new Error("You cannot change the status of your own account.");
      err.status = 403;
      throw err;
    }

    const { status, reason } = req.body || {};
    if (!reason || typeof reason !== "string" || !reason.trim()) {
      const err = new Error("A reason is required to change account status.");
      err.status = 422;
      throw err;
    }

    const normalizedStatus = typeof status === "string" ? status.trim().toUpperCase() : "";
    const statusMap = {
      ACTIVE: "Active",
      SUSPENDED: "Suspended",
      DISABLED: "Inactive",
      INACTIVE: "Inactive",
    };
    const targetStatus = statusMap[normalizedStatus];
    if (!targetStatus) {
      const err = new Error("Choose Active, Suspended or Disabled.");
      err.status = 422;
      throw err;
    }

    const result = await withActor(req.user?.id, async (transaction) => {
      const user = await User.findByPk(targetUserId, {
        include: [
          { model: Student, as: "student" },
          { model: Librarian, as: "librarian" },
        ],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!user) {
        const err = new Error("We could not find that user.");
        err.status = 404;
        throw err;
      }

      const previousStatus = user.status;
      if (previousStatus === targetStatus) {
        const err = new Error("The account already has this status.");
        err.status = 409;
        throw err;
      }

      user.status = targetStatus;
      await user.save({ transaction });

      // Audit log
      await AuditLog.create(
        {
          actor_user_id: req.user.id,
          action: "USER_STATUS_CHANGED",
          entity_table: "users",
          entity_id: String(user.user_id),
          old_values: { status: previousStatus },
          new_values: { status: targetStatus, reason: reason.trim() },
        },
        { transaction },
      );

      // Notification
      if (targetStatus === "Suspended") {
        await Notification.create(
          {
            user_id: user.user_id,
            type: "ACCOUNT_SUSPENDED",
            title: "Account suspended",
            message: `Your account is suspended: ${reason.trim()}. You cannot start new borrowing until it is reactivated.`,
            related_entity_type: "USER",
            related_entity_id: user.user_id,
            audience: "All",
          },
          { transaction },
        );
      } else if (previousStatus === "Suspended" && targetStatus === "Active") {
        await Notification.create(
          {
            user_id: user.user_id,
            type: "ACCOUNT_REACTIVATED",
            title: "Account reactivated",
            message: "Your account was reactivated. Other restrictions may still apply.",
            related_entity_type: "USER",
            related_entity_id: user.user_id,
            audience: "All",
          },
          { transaction },
        );
      }

      const roleUpper = user.role.toUpperCase();
      const accountStatus = targetStatus === "Active" ? "ACTIVE" : targetStatus === "Suspended" ? "SUSPENDED" : "DISABLED";

      return {
        id: String(user.user_id),
        email: user.email,
        role: roleUpper,
        accountStatus,
        emailVerifiedAt: user.email_verified ? user.updated_at.toISOString() : null,
        displayName: `${user.first_name} ${user.last_name}`.trim(),
        studentId: user.student ? String(user.student.user_id) : null,
        studentNumber: user.student ? user.student.student_number : null,
        employeeNumber: user.librarian ? user.librarian.employee_number : null,
        createdAt: user.created_at.toISOString(),
      };
    });

    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/admin/students/:studentId
 * Composed student details for Admin: profile, COR, loans, reservations, fines, live penalty check
 */
// DATEONLY columns come back as strings, so convert through Date.
const isoOrNull = (value) => (value == null ? null : new Date(value).toISOString());

export async function getAdminStudentDetailsHandler(req, res, next) {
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
      const err = new Error("We could not find that student.");
      err.status = 404;
      throw err;
    }

    const user = student.user;
    const userId = user.user_id;

    // Load verifications, loans, reservations, fines, and eligibility in parallel
    const [verifications, loans, reservations, penalties, penaltyCheck] = await Promise.all([
      StudentVerification.findAll({
        where: { user_id: userId },
        include: [{ model: AcademicTerm, as: "term" }],
        order: [["submitted_at", "DESC"]],
      }),
      BorrowedBook.findAll({
        include: [
          {
            model: BorrowRequest,
            as: "request",
            where: { user_id: userId },
            required: true,
          },
          { model: Book, as: "book" },
          { model: BookCopy, as: "copy" },
        ],
        order: [["borrow_date", "DESC"]],
      }),
      Reservation.findAll({
        where: { user_id: userId },
        include: [{ model: Book, as: "book" }],
        order: [["reservation_date", "DESC"]],
      }),
      Penalty.findAll({
        include: [
          {
            model: BorrowedBook,
            as: "borrow",
            include: [
              {
                model: BorrowRequest,
                as: "request",
                where: { user_id: userId },
                required: true,
              },
              { model: Book, as: "book" },
            ],
            required: true,
          },
        ],
        order: [["created_at", "DESC"]],
      }),
      checkBorrowEligibility(userId),
    ]);

    const activeVerification = verifications.find((v) => v.status === "Approved");
    const activeTerm = await AcademicTerm.findOne({ where: { status: "Active" } });

    const roleUpper = user.role.toUpperCase();
    const accountStatus = user.status === "Active" ? "ACTIVE" : user.status === "Suspended" ? "SUSPENDED" : "DISABLED";

    const mappedUser = {
      id: String(user.user_id),
      email: user.email,
      role: roleUpper,
      accountStatus,
      emailVerifiedAt: user.email_verified ? isoOrNull(user.updated_at) : null,
      displayName: `${user.first_name} ${user.last_name}`.trim(),
      studentId: String(student.user_id),
      studentNumber: student.student_number,
      employeeNumber: null,
      createdAt: isoOrNull(user.created_at),
    };

    const mappedProfile = {
      id: String(student.user_id),
      userId: String(student.user_id),
      studentNumber: student.student_number,
      firstName: user.first_name,
      middleName: student.middle_name,
      lastName: user.last_name,
      suffix: student.suffix,
      college: student.college,
      program: student.course,
      yearLevel: student.year_level,
      registryStatus: "UNKNOWN",
    };

    const mappedVerifications = verifications.map((v) => ({
      id: String(v.verification_id),
      academicTermId: String(v.term_id),
      termName: v.term?.name || "",
      status: v.status.toUpperCase(),
      rejectionReason: v.remarks,
      originalFileName: displayProofName(v.proof_file),
      submittedAt: isoOrNull(v.submitted_at),
      reviewedAt: isoOrNull(v.reviewed_at),
      effectiveFrom: isoOrNull(v.valid_from),
      validUntil: isoOrNull(v.valid_until),
    }));

    const mappedLoans = loans.map((l) => ({
      id: String(l.borrow_id),
      bookId: String(l.book_id),
      bookTitle: l.book?.title || "Unknown title",
      copyId: String(l.copy_id),
      copyBarcode: l.copy?.accession_no || "",
      status: l.status === "Borrowed" ? "ACTIVE" : l.status.toUpperCase(),
      borrowedAt: isoOrNull(l.borrow_date),
      dueAt: isoOrNull(l.due_date),
      returnedAt: isoOrNull(l.returned_at),
      renewedCount: l.renewed_count || 0,
    }));

    const mappedReservations = reservations.map((r) => ({
      id: String(r.reservation_id),
      bookId: String(r.book_id),
      bookTitle: r.book?.title || "Unknown title",
      requestedDurationDays: 3,
      status: r.status === "Waiting" ? "WAITING" : r.status.toUpperCase(),
      reservedAt: isoOrNull(r.reservation_date),
      pickupDeadline: isoOrNull(r.expires_at),
      offeredCopyId: null,
    }));

    const mappedFines = penalties.map((p) => ({
      id: String(p.penalty_id),
      penaltyId: String(p.penalty_id),
      loanId: String(p.borrow_id),
      borrowId: String(p.borrow_id),
      returnId: null,
      fineType: p.penalty_type,
      fineTypeLabel: p.penalty_type === "DAMAGE_MINOR" ? "Minor damage" : p.penalty_type === "DAMAGE_MAJOR" ? "Major damage" : "Lost book",
      amount: Number(p.amount),
      paidAmount: Number(p.amount) - Number(p.balance),
      balance: Number(p.balance),
      status: p.status === "Unpaid" ? "UNPAID" : p.status === "Paid" ? "PAID" : "WAIVED",
      recordedAt: isoOrNull(p.created_at),
      student: {
        id: String(student.user_id),
        userId: String(student.user_id),
        studentNumber: student.student_number,
        firstName: user.first_name,
        lastName: user.last_name,
        email: user.email,
      },
      bookTitle: p.borrow?.book?.title || "Unknown title",
      book: {
        id: String(p.borrow?.book_id || ""),
        title: p.borrow?.book?.title || "Unknown title",
        isbn: p.borrow?.book?.isbn || null,
      },
      notes: p.reason || null,
      waivedAt: isoOrNull(p.waived_at),
      waivedBy: p.waived_by ? String(p.waived_by) : null,
      waiveRemarks: p.waive_remarks || null,
    }));

    const corSummary = {
      status: activeVerification ? "APPROVED" : verifications[0]?.status === "Pending" ? "PENDING" : "NONE",
      currentTerm: activeTerm ? { id: String(activeTerm.term_id), name: activeTerm.name } : null,
      latest: mappedVerifications[0] || null,
    };

    const mappedPenaltyCheck = {
      studentId: String(student.user_id),
      checkedAt: new Date().toISOString(),
      eligible: penaltyCheck.eligible,
      accountStatus,
      emailVerified: user.email_verified,
      corStatus: corSummary.status,
      activeCommitmentCount: mappedLoans.filter((l) => l.status === "ACTIVE").length + mappedReservations.filter((r) => r.status === "WAITING").length,
      reasons: penaltyCheck.reasons.map((r) => ({
        code: r.code,
        message: r.message,
        blocking: true,
      })),
      overdueLoans: mappedLoans.filter((l) => l.status === "ACTIVE" && String(l.dueAt).slice(0, 10) < todayInLibraryTz()).map((l) => ({
        loanId: l.id,
        bookTitle: l.bookTitle,
        dueAt: l.dueAt,
        daysOverdue: Math.max(0, daysBetween(l.dueAt, todayInLibraryTz())),
      })),
      unpaidFines: mappedFines.filter((f) => f.status === "UNPAID").map((f) => ({
        fineId: f.id,
        fineType: f.fineType,
        fineTypeLabel: f.fineTypeLabel,
        balance: f.balance,
      })),
    };

    return res.status(200).json({
      user: mappedUser,
      profile: mappedProfile,
      cor: corSummary,
      verifications: mappedVerifications,
      loans: mappedLoans,
      reservations: mappedReservations,
      fines: mappedFines,
      penaltyCheck: mappedPenaltyCheck,
    });
  } catch (error) {
    return next(error);
  }
}
