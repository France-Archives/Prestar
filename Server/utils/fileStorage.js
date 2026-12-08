// Server/utils/fileStorage.js
import multer from "multer";
import { DRIVE_PREFIX } from "./driveStorage.js";

const MAX_COR_BYTES = 10 * 1024 * 1024;
const BAD_SIGNATURE_MESSAGE = "Invalid file content. Real file signature does not match allowed image types (JPEG, PNG, WebP).";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error("Invalid file type. Only realtime captured images (JPEG, PNG, WebP) are allowed.");
    error.status = 400;
    cb(error, false);
  }
};

const rawMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_COR_BYTES,
  },
  fileFilter,
});

/**
 * Checks a buffer against known magic byte signatures for JPEG, PNG, and WebP images.
 * Returns { mimeType, ext } if recognized, or null if unrecognized.
 */
export function detectFileSignature(buffer) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: ".jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: ".png" };
  }

  // WebP: 'RIFF' at 0..3 and 'WEBP' at 8..11
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mimeType: "image/webp", ext: ".webp" };
  }

  return null;
}

export const uploadCorMiddleware = Object.assign(
  (...args) => rawMulter(...args),
  rawMulter,
  {
    single(fieldName = "file") {
      const middleware = rawMulter.single(fieldName);
      return (req, res, next) => {
        middleware(req, res, (err) => {
          if (err) return next(err);
          if (req.file) {
            const sig = detectFileSignature(req.file.buffer);
            if (!sig) {
              const error = new Error(BAD_SIGNATURE_MESSAGE);
              error.status = 400;
              return next(error);
            }
            req.file.mimetype = sig.mimeType;
          }
          next();
        });
      };
    },
  }
);

/**
 * Parses a realtime camera capture sent as a data URL into { buffer, mimeType, ext }.
 */
export function parseCorDataUrl(dataUrl) {
  const fail = (message) => Object.assign(new Error(message), { status: 400 });
  if (typeof dataUrl !== "string" || !dataUrl.trim()) throw fail("No image data provided.");

  const matches = dataUrl.match(/^data:image\/[A-Za-z0-9.+-]+;base64,(.+)$/s);
  if (!matches) throw fail("Invalid data URL format. Must be a valid data:image/... base64 string.");

  const buffer = Buffer.from(matches[1].trim(), "base64");
  if (buffer.length === 0) throw fail("Image buffer is empty.");
  if (buffer.length > MAX_COR_BYTES) throw fail("Uploaded photo exceeds maximum allowed size of 10MB.");

  const signature = detectFileSignature(buffer);
  if (!signature) throw fail(BAD_SIGNATURE_MESSAGE);
  return { buffer, mimeType: signature.mimeType, ext: signature.ext };
}

/** File name shown to clients: never expose a raw drive:<id> reference. */
export function displayProofName(proofFile) {
  if (!proofFile) return "";
  return String(proofFile).startsWith(DRIVE_PREFIX) ? "COR photo" : proofFile;
}
