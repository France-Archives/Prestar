// Run after renewing GMAIL_REFRESH_TOKEN: npm run drive:check
import "../config/config.js";
import { isDriveConfigured, uploadToDrive, downloadFromDrive, deleteFromDrive } from "../utils/driveStorage.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

function fail(message) {
  console.error(`Drive check FAILED: ${message}`);
  process.exit(1);
}

if (!isDriveConfigured()) fail("not configured. Set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN in Server/.env.");

let id;
try {
  id = await uploadToDrive({ buffer: PNG, name: "prestar-drive-check.png", mimeType: "image/png", folder: "COR" });
  const back = await downloadFromDrive(id);
  if (!back || !back.equals(PNG)) fail("the file came back different from what was uploaded.");
  if (!(await deleteFromDrive(id))) fail("could not delete the test file.");
  console.log("Drive OK");
} catch (err) {
  if (id) await deleteFromDrive(id);
  fail(err.status === 503
    ? "the Google token is expired or revoked (or Drive is unavailable). Get a new refresh token in the OAuth Playground and update GMAIL_REFRESH_TOKEN."
    : `Google Drive could not be reached (${err.message}).`);
}
