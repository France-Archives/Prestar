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
import withActor from "../utils/withActor.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import {
  MAX_ACTIVE_BORROWS,
  MAX_COPIES_PER_BOOK,
  PICKUP_WINDOW_DAYS,
  RENEWAL_LIMIT,
} from "../config/libraryRules.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const namePattern = /^\p{L}[\p{L}\s'.-]*$/u;
const BCRYPT_SALT_ROUNDS = 10;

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
        order: [["created_at", "DESC"]],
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
        order: [["created_at", "DESC"]],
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
      emailVerifiedAt: user.email_verified ? user.updated_at.toISOString() : null,
      displayName: `${user.first_name} ${user.last_name}`.trim(),
      studentId: String(student.user_id),
      studentNumber: student.student_number,
      employeeNumber: null,
      createdAt: user.created_at.toISOString(),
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
      originalFileName: v.proof_file || "",
      submittedAt: v.created_at.toISOString(),
      reviewedAt: v.reviewed_at ? v.reviewed_at.toISOString() : null,
      effectiveFrom: v.valid_from ? v.valid_from.toISOString() : null,
      validUntil: v.valid_until ? v.valid_until.toISOString() : null,
    }));

    const mappedLoans = loans.map((l) => ({
      id: String(l.borrow_id),
      bookId: String(l.book_id),
      bookTitle: l.book?.title || "Unknown title",
      copyId: String(l.copy_id),
      copyBarcode: l.copy?.accession_no || "",
      status: l.status === "Borrowed" ? "ACTIVE" : l.status.toUpperCase(),
      borrowedAt: l.borrow_date.toISOString(),
      dueAt: l.due_date.toISOString(),
      returnedAt: l.returned_at ? l.returned_at.toISOString() : null,
      renewedCount: l.renewed_count || 0,
    }));

    const mappedReservations = reservations.map((r) => ({
      id: String(r.reservation_id),
      bookId: String(r.book_id),
      bookTitle: r.book?.title || "Unknown title",
      requestedDurationDays: 3,
      status: r.status === "Waiting" ? "WAITING" : r.status.toUpperCase(),
      reservedAt: r.created_at.toISOString(),
      pickupDeadline: r.expires_at ? r.expires_at.toISOString() : null,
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
      recordedAt: p.created_at.toISOString(),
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
      waivedAt: p.waived_at ? p.waived_at.toISOString() : null,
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
      overdueLoans: mappedLoans.filter((l) => l.status === "ACTIVE" && new Date(l.dueAt) < new Date()).map((l) => ({
        loanId: l.id,
        bookTitle: l.bookTitle,
        dueAt: l.dueAt,
        daysOverdue: Math.max(0, Math.floor((Date.now() - new Date(l.dueAt).getTime()) / 86400000)),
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

/**
 * POST /api/admin/notifications/broadcast
 * Broadcast general in-app notice to target audience
 */
export async function broadcastNotificationHandler(req, res, next) {
  try {
    const { audience, title, message } = req.body || {};
    if (!title || typeof title !== "string" || !title.trim()) {
      const err = new Error("Title is required.");
      err.status = 422;
      throw err;
    }
    if (!message || typeof message !== "string" || !message.trim()) {
      const err = new Error("Message is required.");
      err.status = 422;
      throw err;
    }

    const where = { status: { [Op.ne]: "Inactive" } };
    if (audience === "ALL_STUDENTS") where.role = "Student";
    else if (audience === "ALL_STAFF") where.role = { [Op.in]: ["Librarian", "Admin"] };

    const targetUsers = await User.findAll({ where, attributes: ["user_id"] });
    if (!targetUsers.length) {
      return res.status(200).json({ recipients: 0, message: "No active users found for this audience." });
    }

    await withActor(req.user?.id, async (transaction) => {
      const items = targetUsers.map((u) => ({
        user_id: u.user_id,
        type: "GENERAL",
        title: title.trim(),
        message: message.trim(),
        related_entity_type: null,
        related_entity_id: null,
      }));
      await Notification.bulkCreate(items, { transaction });

      await AuditLog.create(
        {
          actor_user_id: req.user.id,
          action: "NOTICE_BROADCAST",
          entity_table: "notifications",
          entity_id: null,
          old_values: null,
          new_values: { audience, title: title.trim(), recipientCount: targetUsers.length },
        },
        { transaction },
      );
    });

    return res.status(200).json({
      message: `Notice broadcast to ${targetUsers.length} recipients.`,
      recipients: targetUsers.length,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/admin/notifications
 * List all notifications for administration
 */
export async function listAllNotificationsHandler(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize || req.query.limit, 10) || 10));
    const offset = (page - 1) * pageSize;

    const where = {};
    if (req.query.type) where.type = req.query.type;
    if (req.query.search && req.query.search.trim()) {
      const term = `%${req.query.search.trim()}%`;
      where[Op.or] = [
        { title: { [Op.iLike]: term } },
        { message: { [Op.iLike]: term } },
      ];
    }

    const { count, rows } = await Notification.findAndCountAll({
      where,
      include: [{ model: User, as: "user", attributes: ["first_name", "last_name", "email"] }],
      order: [["created_at", "DESC"]],
      limit: pageSize,
      offset,
    });

    const data = rows.map((n) => {
      const u = n.user;
      const recipientName = u ? `${u.first_name} ${u.last_name}`.trim() : "Unknown";
      return {
        id: String(n.notification_id),
        type: n.type,
        title: n.title,
        message: n.message,
        relatedEntityType: n.related_entity_type,
        relatedEntityId: n.related_entity_id ? String(n.related_entity_id) : null,
        readAt: n.read_at ? n.read_at.toISOString() : null,
        createdAt: n.created_at.toISOString(),
        recipientName,
      };
    });

    return res.status(200).json({
      data,
      meta: {
        page,
        pageSize,
        total: count,
      },
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/admin/settings
 * Read-only system policy settings exposed from server rules
 */
export async function getSettingsHandler(_req, res, next) {
  try {
    const nowIso = new Date().toISOString();
    const settings = [
      { key: "MAX_ACTIVE_COMMITMENTS", value: MAX_ACTIVE_BORROWS, valueType: "NUMBER", updatedAt: nowIso },
      { key: "MAX_ACTIVE_SAME_TITLE", value: MAX_COPIES_PER_BOOK, valueType: "NUMBER", updatedAt: nowIso },
      { key: "PICKUP_HOLD_DAYS", value: PICKUP_WINDOW_DAYS, valueType: "NUMBER", updatedAt: nowIso },
      { key: "RESERVATION_HOLD_DAYS", value: 3, valueType: "NUMBER", updatedAt: nowIso },
      { key: "OVERDUE_GRACE_DAYS", value: 3, valueType: "NUMBER", updatedAt: nowIso },
      { key: "RENEWAL_LIMIT", value: RENEWAL_LIMIT, valueType: "NUMBER", updatedAt: nowIso },
      { key: "DUE_SOON_DAYS", value: 2, valueType: "NUMBER", updatedAt: nowIso },
    ];
    return res.status(200).json(settings);
  } catch (error) {
    return next(error);
  }
}
