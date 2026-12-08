// Server/middleware/avatarUpload.js
import multer from "multer";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: AVATAR_MAX_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      const error = new Error("Invalid file type. Only JPEG, PNG, and WebP images are allowed.");
      error.status = 400;
      cb(error, false);
    }
  },
});

const singleAvatarUpload = upload.single("avatar");

/**
 * Handles multipart profile photo uploads on field name "avatar".
 * Enforces a 2 MB size cap and JPEG/PNG/WebP MIME allowlist (magic bytes are verified in the storage service).
 */
export function handleAvatarUpload(req, res, next) {
  singleAvatarUpload(req, res, (err) => {
    if (err) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          error: "Profile photo exceeds the maximum allowed size of 2 MB.",
        });
      }
      return res.status(err.status || 400).json({
        error: err.message || "Failed to process uploaded profile photo.",
      });
    }
    return next();
  });
}

export default handleAvatarUpload;
