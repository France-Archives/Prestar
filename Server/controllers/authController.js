// Server/controllers/authController.js
import bcrypt from "bcrypt";
import { Admin, Course, Librarian, Student, StudentVerification, User, sequelize } from "../models/index.js";
import { findCourseId } from "../services/signupService.js";
import { getUserAccess } from "../services/rbacService.js";
import generateToken from "../utils/generateToken.js";
import { getDashboardRoute } from "../utils/roleRoutes.js";
import { getUserInterests } from "../services/interestService.js";
import { findActiveSuspension } from "../services/borrowEligibilityService.js";
import { accountStatusCode, canSignIn } from "../utils/accountStatus.js";
import { deleteStoredAvatar, loadAvatar, saveAvatarBuffer, toAvatarUrl } from "../services/avatarStorageService.js";

const COOKIE_NAME = "auth_token";
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
// Compared against when the email is unknown so the response takes as long as a real check.
const DUMMY_HASH = bcrypt.hashSync("prestar-login-timing-placeholder", 12);

async function recordFailedLogin(userId) {
  await sequelize.query(
    `UPDATE users
     SET failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
         locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN NOW() + make_interval(mins => $3) ELSE locked_until END
     WHERE user_id = $1`,
    { bind: [userId, MAX_FAILED_LOGINS, LOCKOUT_MINUTES] },
  );
}

export async function login(req, res) {
  try {
    const user = await User.unscoped().findOne({
      where: { email: req.body.email },
      attributes: ["user_id", "email", "password_hash", "role", "status", "first_name", "last_name",
        "token_version", "failed_login_count", "locked_until"],
    });

    const passwordMatches = await bcrypt.compare(req.body.password, user?.password_hash ?? DUMMY_HASH);
    const locked = user?.locked_until && new Date(user.locked_until) > new Date();

    // Same answer for unknown, inactive, locked and wrong-password so none of them can be told apart.
    if (!canSignIn(user) || locked || !passwordMatches) {
      if (user && !locked && !passwordMatches) await recordFailedLogin(user.user_id);
      return res.status(401).json({ error: "Invalid email or password." });
    }

    if (user.failed_login_count > 0 || user.locked_until) {
      await user.update({ failed_login_count: 0, locked_until: null });
    }

    const token = generateToken(user);

    return res
      .cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: SIX_HOURS_MS })
      .set("Cache-Control", "no-store")
      .set("Pragma", "no-cache")
      .status(200)
      .json({
        message: "Login successful.",
      });
  } catch (error) {
    console.error("Login failed:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function logout(_req, res) {
  try {
    return res
      .clearCookie(COOKIE_NAME, cookieOptions)
      .status(200)
      .json({ message: "Logged out successfully." });
  } catch (error) {
    console.error("Logout failed:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function getCurrentUser(req, res) {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) {
      return res.status(401).json({ error: "User not found." });
    }
    // An upgraded student holds a students row AND a librarians row; each shows whenever it exists.
    const [student, librarian, adminRow] = await Promise.all([
      Student.findByPk(user.id), Librarian.findByPk(user.id), Admin.findByPk(user.id),
    ]);
    const access = await getUserAccess(user.id);
    const accountTypes = [
      ...(student ? ["STUDENT"] : []),
      ...(librarian ? ["LIBRARIAN"] : []),
      ...(adminRow || access.roles.some((r) => r.code === "ADMIN") ? ["ADMIN"] : []),
    ];

    const interests = student ? await getUserInterests(user.id) : [];
    const suspension = student ? await findActiveSuspension(user.id) : null;

    const sessionUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      accountTypes,
      status: user.status,
      accountStatus: accountStatusCode(user.status),
      suspension: suspension
        ? { reason: suspension.reason_details, startDate: suspension.start_date, endDate: suspension.end_date }
        : null,
      emailVerified: user.email_verified === true,
      firstName: user.first_name,
      lastName: user.last_name,
      displayName: `${user.first_name || ""} ${user.last_name || ""}`.trim(),
      avatarUrl: toAvatarUrl(user.user_id, user.avatar_url),
      interests,
      student: student ? {
        id: student.user_id,
        userId: student.user_id,
        studentNumber: student.student_number,
        middleName: student.middle_name,
        suffix: student.suffix,
        college: student.college,
        course: student.course,
        program: student.course,
        yearLevel: student.year_level,
        interests,
      } : null,
      librarian: librarian ? {
        id: librarian.user_id,
        userId: librarian.user_id,
        employeeNumber: librarian.employee_number,
      } : null,
      roles: access.roles,
      permissions: access.permissions,
    };

    return res.status(200).json({
      user: sessionUser,
      data: sessionUser,
      dashboardUrl: getDashboardRoute(req.user?.role),
      dashboard_url: getDashboardRoute(req.user?.role),
    });
  } catch (error) {
    console.error("Session check failed:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function updateProfile(req, res) {
  try {
    const userId = req.user.id;
    const { first_name, last_name, ...studentFields } = req.profile;

    const user = await User.findByPk(userId);
    if (!user) return res.status(404).json({ error: "User not found." });

    const student = user.role === "Student" ? await Student.findByPk(userId) : null;
    if (student && Object.keys(studentFields).length > 0) {
      const changesEnrolment = ["college", "course"].some(
        (field) => field in studentFields && studentFields[field] !== student[field],
      );
      // College and course are what the librarian checked against the COR; after approval they are fixed.
      if (changesEnrolment && await StudentVerification.count({ where: { user_id: userId, status: "Approved" } })) {
        return res.status(409).json({
          error: "College and course cannot be changed after your COR has been approved. Ask the library staff for help.",
        });
      }
      if (changesEnrolment) {
        studentFields.course_id = await findCourseId(
          Course,
          studentFields.college ?? student.college,
          studentFields.course ?? student.course,
        );
      }
      await student.update(studentFields);
    }

    const userUpdates = {};
    if (first_name !== undefined) userUpdates.first_name = first_name;
    if (last_name !== undefined) userUpdates.last_name = last_name;
    if (Object.keys(userUpdates).length > 0) {
      await user.update(userUpdates);
    }

    return getCurrentUser(req, res);
  } catch (error) {
    console.error("Update profile failed:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function uploadAvatar(req, res) {
  let savedRef = null;
  try {
    if (!req.file?.buffer) {
      return res.status(400).json({ error: "No image file uploaded." });
    }

    const user = await User.findByPk(req.user.id);
    if (!user) {
      return res.status(401).json({ error: "User not found." });
    }

    savedRef = await saveAvatarBuffer(req.file.buffer, user.user_id);
    const previousRef = user.avatar_url;
    await user.update({ avatar_url: savedRef });
    const avatarUrl = toAvatarUrl(user.user_id, savedRef);
    savedRef = null; // saved: keep it even if a later step fails
    if (previousRef) await deleteStoredAvatar(previousRef);

    return res.status(200).json({
      data: { avatarUrl },
      avatarUrl,
    });
  } catch (error) {
    if (savedRef) await deleteStoredAvatar(savedRef);
    // 4xx: bad file; 502/503: Drive is down or the Google token expired.
    if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("Avatar upload failed:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function deleteAvatar(req, res) {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) {
      return res.status(401).json({ error: "User not found." });
    }

    const previousUrl = user.avatar_url;
    await user.update({ avatar_url: null });

    if (previousUrl) {
      await deleteStoredAvatar(previousUrl);
    }

    return res.status(200).json({
      data: { avatarUrl: null },
      avatarUrl: null,
    });
  } catch (error) {
    console.error("Avatar delete failed:", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}

// GET /api/auth/avatar/:userId: a user's profile photo, streamed from Drive (signed-in users only).
export async function getAvatar(req, res, next) {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isSafeInteger(userId) || userId < 1) return res.status(404).json({ error: "Photo not found." });
    const user = await User.findByPk(userId, { attributes: ["user_id", "avatar_url"] });
    const avatar = user && await loadAvatar(user.avatar_url);
    if (!avatar) return res.status(404).json({ error: "Photo not found." });
    res.set({ "Content-Type": avatar.mimeType, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
    return res.status(200).end(avatar.buffer);
  } catch (error) {
    if (error?.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}
