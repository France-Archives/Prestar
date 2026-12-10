// Server/controllers/verificationController.js
import crypto from "node:crypto";
import { Op } from "sequelize";
import {
  approveStudentVerification,
  expireOverdueVerifications,
  formatDateOnly,
  formatVerification,
  getActiveTerm,
  listAcademicTerms,
  rejectStudentVerification,
} from "../services/academicTermService.js";
import { AcademicTerm, Student, StudentVerification, User, sequelize } from "../models/index.js";
import { createNotification } from "../services/notificationService.js";
import { loadAccess } from "../middleware/roleMiddleware.js";
import { detectFileSignature, displayProofName, parseCorDataUrl } from "../utils/fileStorage.js";
import { deleteFromDrive, downloadFromDrive, parseDriveRef, toDriveRef, uploadToDrive } from "../utils/driveStorage.js";

/**
 * GET /api/academic-terms
 */
export async function getTerms(req, res, next) {
  try {
    const terms = await listAcademicTerms();
    return res.status(200).json(terms);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/me/verifications or GET /api/verifications/me
 */
export async function getMyVerifications(req, res, next) {
  try {
    await expireOverdueVerifications();

    const verifications = await StudentVerification.findAll({
      where: { user_id: req.user.id },
      include: [{ model: AcademicTerm, as: "term" }],
      order: [["submitted_at", "DESC"]],
    });

    const formatted = verifications.map((v) => {
      const base = formatVerification(v);
      return {
        ...base,
        originalFileName: displayProofName(v.proof_file),
        proofFile: v.proof_file,
      };
    });
    return res.status(200).json(formatted);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/me/verifications/:id
 * Student views details of their own verification record (owner only).
 */
export async function getMyVerificationDetails(req, res, next) {
  try {
    await expireOverdueVerifications();

    const verificationId = req.params.id;
    const verification = await StudentVerification.findByPk(verificationId, {
      include: [{ model: AcademicTerm, as: "term" }],
    });

    if (!verification) {
      return res.status(404).json({ error: "Verification record not found." });
    }

    if (String(verification.user_id) !== String(req.user.id)) {
      return res.status(403).json({ error: "You are not authorized to view this verification." });
    }

    const base = formatVerification(verification);
    return res.status(200).json({
      ...base,
      originalFileName: displayProofName(verification.proof_file),
      proofFile: verification.proof_file,
    });
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/me/verifications or POST /api/verifications
 * Student submits COR document proof (realtime photo or file upload).
 */
export async function submitVerification(req, res, next) {
  try {
    const userId = req.user.id;
    let originalFileName = "cor_proof.jpg";
    let upload; // { buffer, mimeType, ext }

    const candidateData =
      req.body?.image ||
      req.body?.file ||
      req.body?.proof_file ||
      req.body?.proofFile;

    const isDataUrl =
      typeof candidateData === "string" &&
      candidateData.startsWith("data:image/");

    // 1. Uploaded via multer (multipart/form-data, memory storage)
    if (req.file) {
      if (!req.file.buffer?.length) {
        return res.status(400).json({ error: "Uploaded file cannot be empty." });
      }
      const signature = detectFileSignature(req.file.buffer);
      if (!signature) {
        return res.status(400).json({
          error: "Invalid file content. Real file signature does not match allowed image types (JPEG, PNG, WebP).",
        });
      }
      upload = { buffer: req.file.buffer, ...signature };
      originalFileName = req.file.originalname;
    }
    // 2. Sent as base64 / data URL (e.g. from camera capture)
    else if (isDataUrl) {
      upload = parseCorDataUrl(candidateData);
      originalFileName = req.body?.originalFileName || "camera_cor.jpg";
    }
    // 3. Reject empty or invalid submissions
    else {
      return res.status(400).json({
        error: "A valid realtime captured image (data:image/... or camera image upload) is required.",
      });
    }

    // COR always attaches to the admin-managed Active term
    const term = await getActiveTerm();
    if (!term) {
      return res.status(409).json({ error: "There is no active academic term yet. Please try again once the library opens the term." });
    }

    // Check if a verification record already exists for this student and term
    let verification = await StudentVerification.findOne({
      where: {
        user_id: userId,
        term_id: term.term_id,
      },
    });

    const alreadyApproved = () => res.status(409).json({
      error: `Your COR for ${term.term_name || "this term"} is already approved. You can upload a new one next term.`,
    });
    // Cheap pre-check so an approved COR never costs a Drive upload (the row lock below is the real guard).
    if (verification?.status === "Approved") return alreadyApproved();

    let newId;
    try {
      newId = await uploadToDrive({
        buffer: upload.buffer,
        name: `cor_${userId}_${Date.now()}_${crypto.randomBytes(8).toString("hex")}${upload.ext}`,
        mimeType: upload.mimeType,
        folder: "COR",
      });
    } catch (uploadErr) {
      if (uploadErr.status === 502 || uploadErr.status === 503) {
        return res.status(uploadErr.status).json({ error: uploadErr.message });
      }
      throw uploadErr;
    }
    const storedFileName = toDriveRef(newId);

    // A re-upload of a COR that is still Pending is already in the review queue: staff were told once.
    let alreadyQueued = false;
    let replacedFile = null;
    try {
      if (verification) {
        // Row lock: a COR approved while this upload was in flight is never reset to Pending, and
        // the file replaced is exactly the one this update overwrote (even with concurrent uploads).
        const replaced = await sequelize.transaction(async (transaction) => {
          const locked = await StudentVerification.findByPk(verification.verification_id, { transaction, lock: transaction.LOCK.UPDATE });
          if (locked.status === "Approved") return null;
          replacedFile = locked.proof_file;
          alreadyQueued = locked.status === "Pending";
          return locked.update({
            proof_file: storedFileName,
            status: "Pending",
            submitted_at: new Date(),
            reviewed_by: null,
            reviewed_at: null,
            valid_from: null,
            valid_until: null,
            remarks: null,
          }, { transaction });
        });
        if (!replaced) {
          await deleteFromDrive(newId);
          return alreadyApproved();
        }
        verification = replaced;
      } else {
        verification = await StudentVerification.create({
          user_id: userId,
          term_id: term.term_id,
          proof_file: storedFileName,
          status: "Pending",
          submitted_at: new Date(),
        });
      }
    } catch (dbErr) {
      await deleteFromDrive(newId); // no orphan on Drive
      throw dbErr;
    }

    // After commit: the old document is no longer referenced. A legacy (non-Drive) value is left alone;
    // deleteFromDrive never throws, a failure only leaves a stray file.
    const oldId = parseDriveRef(replacedFile);
    if (oldId && oldId !== newId) await deleteFromDrive(oldId);

    // Create notification for student
    try {
      await createNotification({
        userId,
        type: "COR_SUBMITTED",
        title: "COR submitted",
        message: `Your COR was submitted for ${term.term_name || "the active term"} and is awaiting review.`,
        relatedEntityType: "STUDENT_VERIFICATION",
        relatedEntityId: verification.verification_id,
      });
    } catch (notifErr) {
      console.warn("[Notification] Error creating COR_SUBMITTED notification for student:", notifErr.message);
    }

    // Create notifications for staff reviewers (Librarians and Admins) when the COR enters the queue
    if (!alreadyQueued) try {
      // Upgraded librarians keep users.role Student and review through the COR_REVIEW permission.
      const reviewers = await User.findAll({
        where: {
          status: "Active",
          [Op.or]: [
            { role: { [Op.in]: ["Admin", "Librarian"] } },
            { user_id: { [Op.in]: sequelize.literal(`(SELECT ur.user_id FROM user_roles ur
                JOIN role_permissions rp ON rp.role_id = ur.role_id
                JOIN permissions p ON p.permission_id = rp.permission_id WHERE p.code = 'COR_REVIEW')`) } },
          ],
        },
        attributes: ["user_id"],
      });
      await Promise.all(
        reviewers.map((r) =>
          createNotification({
            userId: r.user_id,
            type: "COR_SUBMITTED",
            title: "New COR submitted",
            message: "A student submitted a COR for review.",
            relatedEntityType: "STUDENT_VERIFICATION",
            relatedEntityId: verification.verification_id,
            audience: "Staff",
          }).catch(() => null)
        )
      );
    } catch (reviewerNotifErr) {
      console.warn("[Notification] Error creating reviewer notification:", reviewerNotifErr.message);
    }

    return res.status(201).json({
      ...formatVerification(verification, term),
      originalFileName,
      proofFile: storedFileName,
    });
  } catch (error) {
    return next(error);
  }
}

export const STAFF_VERIFICATION_INCLUDES = [
  { model: AcademicTerm, as: "term" },
  {
    model: User,
    as: "user",
    attributes: ["user_id", "first_name", "last_name", "email", "role"],
    include: [
      {
        model: Student,
        as: "student",
        attributes: [
          "student_number",
          "middle_name",
          "suffix",
          "college",
          "course",
          "year_level",
          "student_type",
        ],
      },
    ],
  },
  {
    model: User,
    as: "reviewer",
    attributes: ["user_id", "first_name", "last_name", "email", "role"],
  },
];

export function formatStaffVerification(verification) {
  const v = typeof verification?.get === "function" ? verification.get({ plain: true }) : verification;
  if (!v) return null;

  const base = formatVerification(v, v.term);
  const studentUser = v.user;
  const studentProfile = studentUser?.student || v.student;
  const reviewerUser = v.reviewer;

  const fullName = studentUser
    ? `${studentUser.first_name || ""} ${studentUser.last_name || ""}`.trim()
    : "";

  return {
    ...base,
    originalFileName: displayProofName(v.proof_file),
    proofFile: v.proof_file,
    student: studentUser
      ? {
          id: String(studentUser.user_id),
          studentNumber: studentProfile?.student_number || "",
          name: fullName,
          email: studentUser.email,
          college: studentProfile?.college || null,
          course: studentProfile?.course || null,
          yearLevel: studentProfile?.year_level ?? null,
          studentType: studentProfile?.student_type || null,
        }
      : null,
    reviewer: reviewerUser
      ? {
          id: String(reviewerUser.user_id),
          name: `${reviewerUser.first_name || ""} ${reviewerUser.last_name || ""}`.trim(),
          email: reviewerUser.email,
          role: reviewerUser.role,
        }
      : null,
  };
}

/**
 * GET /api/staff/verifications (and aliases: /api/admin/verifications, /api/librarian/verifications, /api/verifications)
 * Librarian or Admin views queue with student details, status filtering, and search capability.
 */
export async function getStaffQueue(req, res, next) {
  try {
    await expireOverdueVerifications();

    const { status, search } = req.query;
    const where = {};

    if (status && String(status).trim().toUpperCase() !== "ALL") {
      const statusStr = String(status).trim();
      const STATUS_MAP = {
        pending: "Pending",
        approved: "Approved",
        rejected: "Rejected",
        expired: "Expired",
        superseded: "Superseded",
      };
      where.status =
        STATUS_MAP[statusStr.toLowerCase()] ||
        (statusStr.charAt(0).toUpperCase() + statusStr.slice(1).toLowerCase());
    }

    const verifications = await StudentVerification.findAll({
      where,
      include: STAFF_VERIFICATION_INCLUDES,
      order: [["submitted_at", "DESC"]],
    });

    let formatted = verifications.map((v) => formatStaffVerification(v));

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      formatted = formatted.filter((item) => {
        const student = item.student;
        return (
          student?.name?.toLowerCase().includes(q) ||
          student?.studentNumber?.toLowerCase().includes(q) ||
          student?.email?.toLowerCase().includes(q) ||
          student?.college?.toLowerCase().includes(q) ||
          student?.course?.toLowerCase().includes(q) ||
          item.termName?.toLowerCase().includes(q) ||
          item.originalFileName?.toLowerCase().includes(q) ||
          item.proofFile?.toLowerCase().includes(q) ||
          item.status?.toLowerCase().includes(q) ||
          item.remarks?.toLowerCase().includes(q) ||
          item.rejectionReason?.toLowerCase().includes(q)
        );
      });
    }

    // Sort: Pending submissions first, then newest first
    formatted.sort((a, b) => {
      const aPending = a.status === "Pending" ? 0 : 1;
      const bPending = b.status === "Pending" ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      const aTime = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
      const bTime = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
      return bTime - aTime;
    });

    return res.status(200).json(formatted);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/staff/verifications/:id (and aliases: /api/admin/verifications/:id, /api/librarian/verifications/:id, /api/verifications/:id)
 * Librarian or Admin views details of a verification record.
 */
export async function getStaffVerificationDetails(req, res, next) {
  try {
    await expireOverdueVerifications();

    const verificationId = req.params.id;
    const verification = await StudentVerification.findByPk(verificationId, {
      include: STAFF_VERIFICATION_INCLUDES,
    });

    if (!verification) {
      return res.status(404).json({ error: "Verification record not found." });
    }

    return res.status(200).json(formatStaffVerification(verification));
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/staff/verifications/:id/approve (and aliases: /api/admin/verifications/:id/approve, /api/librarian/verifications/:id/approve, /api/verifications/:id/approve)
 * Approves COR:
 * - Updates status to 'Approved'
 * - Sets valid_from to approval date
 * - Sets valid_until to end of term
 * - Creates a COR_APPROVED notification
 */
export async function approveVerificationHandler(req, res, next) {
  try {
    const verificationId = req.params.id;
    const reviewerId = req.user.id;
    const remarks = req.body?.remarks || "Approved";

    const result = await approveStudentVerification({
      verificationId,
      reviewerId,
      approvalDate: new Date(),
      remarks,
    });

    // Notify the student
    if (result.userId) {
      try {
        await createNotification({
          userId: result.userId,
          type: "COR_APPROVED",
          title: "COR approved",
          message: `Your COR for ${result.termName || "the active term"} was approved. It is valid until ${result.validUntil}. You can now borrow books.`,
          relatedEntityType: "STUDENT_VERIFICATION",
          relatedEntityId: verificationId,
        });
      } catch (notifErr) {
        console.warn("[Notification] Error creating COR_APPROVED notification:", notifErr.message);
      }
    }

    const updated = await StudentVerification.findByPk(verificationId, {
      include: STAFF_VERIFICATION_INCLUDES,
    });

    return res.status(200).json(updated ? formatStaffVerification(updated) : result);
  } catch (error) {
    return next(error);
  }
}

/**
 * POST /api/staff/verifications/:id/reject (and aliases: /api/admin/verifications/:id/reject, /api/librarian/verifications/:id/reject, /api/verifications/:id/reject)
 * Rejects COR:
 * - Updates status to 'Rejected'
 * - Records rejection reason in remarks
 * - Creates a COR_REJECTED notification
 * - Student remains unverified
 */
export async function rejectVerificationHandler(req, res, next) {
  try {
    const verificationId = req.params.id;
    const reviewerId = req.user.id;
    const reason = req.body?.reason || req.body?.remarks;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: "A reason is required to reject a COR." });
    }

    const result = await rejectStudentVerification({
      verificationId,
      reviewerId,
      remarks: reason.trim(),
      rejectionDate: new Date(),
    });

    // Notify the student
    if (result.userId) {
      try {
        await createNotification({
          userId: result.userId,
          type: "COR_REJECTED",
          title: "COR not approved",
          message: `Your COR was not approved. Reason: ${reason.trim()}. Upload a corrected document for review.`,
          relatedEntityType: "STUDENT_VERIFICATION",
          relatedEntityId: verificationId,
        });
      } catch (notifErr) {
        console.warn("[Notification] Error creating COR_REJECTED notification:", notifErr.message);
      }
    }

    const updated = await StudentVerification.findByPk(verificationId, {
      include: STAFF_VERIFICATION_INCLUDES,
    });

    return res.status(200).json(updated ? formatStaffVerification(updated) : result);
  } catch (error) {
    return next(error);
  }
}

/**
 * GET /api/staff/verifications/:id/document or GET /api/me/verifications/:id/document
 * Securely streams the stored COR document to authorized reviewers (Admin, Librarian) or the student owner.
 */
export async function streamVerificationDocument(req, res, next) {
  try {
    const verificationId = req.params.id;
    const verification = await StudentVerification.findByPk(verificationId);

    if (!verification) {
      return res.status(404).json({ error: "Verification record not found." });
    }

    // Authorization check: COR reviewers (RBAC) or the student owner
    const isStaff = (await loadAccess(req)).permissions.includes("COR_REVIEW");
    const isOwner = String(verification.user_id) === String(req.user.id);

    if (!isStaff && !isOwner) {
      return res.status(403).json({ error: "You are not authorized to view this document." });
    }

    const notFound = () => res.status(404).json({ error: "Document file not found in storage." });
    const fileId = parseDriveRef(verification.proof_file);
    if (!fileId) return notFound();

    let buffer;
    try {
      buffer = await downloadFromDrive(fileId);
    } catch (driveErr) {
      if (driveErr.status === 502 || driveErr.status === 503) {
        return res.status(driveErr.status).json({ error: driveErr.message });
      }
      throw driveErr;
    }
    const signature = buffer && detectFileSignature(buffer);
    if (!signature) return notFound();

    res.setHeader("Content-Type", signature.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="cor-${verification.verification_id}${signature.ext}"`);
    res.setHeader("Cache-Control", "private, no-cache, no-store, must-revalidate");
    return res.end(buffer);
  } catch (error) {
    return next(error);
  }
}
