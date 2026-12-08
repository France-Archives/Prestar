// Google Drive storage for COR photos, book covers and profile photos (same OAuth client as gmailService).
import "../config/config.js"; // ensures dotenv is loaded before reading env vars
import { Readable } from "node:stream";
import { google } from "googleapis";

export const DRIVE_PREFIX = "drive:";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const FOLDERS = new Set(["COR", "Covers", "Avatars"]);
const REFRESH_HINT = "[Drive] Google refused the refresh token (expired or revoked). Get a new one in the OAuth Playground and update GMAIL_REFRESH_TOKEN.";

let injected = null;
let envClient = null;
const folderCache = new Map(); // folder name -> Promise<folderId>

export function toDriveRef(fileId) {
  return `${DRIVE_PREFIX}${fileId}`;
}

export function parseDriveRef(value) {
  if (typeof value !== "string" || !value.startsWith(DRIVE_PREFIX)) return null;
  const id = value.slice(DRIVE_PREFIX.length);
  return /^[A-Za-z0-9_-]{1,200}$/.test(id) ? id : null;
}

function envConfigured() {
  return ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"].every((k) => (process.env[k] || "").trim());
}

export function isDriveConfigured() {
  return Boolean(injected) || envConfigured();
}

export function setDriveClient(client) {
  injected = client || null;
  folderCache.clear();
}

function makeError(status, message) {
  return Object.assign(new Error(message), { status, driveError: true });
}

function getClient() {
  if (injected) return injected;
  if (!envConfigured()) throw makeError(503, "File storage is not configured on the server.");
  if (!envClient) {
    const auth = new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      "https://developers.google.com/oauthplayground",
    );
    auth.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });
    envClient = google.drive({ version: "v3", auth });
  }
  return envClient;
}

function httpStatus(err) {
  return err?.response?.status ?? (typeof err?.code === "number" ? err.code : Number(err?.code));
}

function isNotFound(err) {
  return httpStatus(err) === 404;
}

function mapError(op, err) {
  if (err?.driveError) return err;
  const data = err?.response?.data?.error;
  const text = typeof data === "string" ? data : data?.message || "";
  if (/invalid_grant/.test(text) || /invalid_grant/.test(err?.message || "") || httpStatus(err) === 401) {
    console.error(REFRESH_HINT);
    return makeError(503, "File storage is unavailable right now. Please try again later.");
  }
  console.error(`[Drive] ${op} failed: ${err?.message}`);
  return makeError(502, "Could not reach file storage. Please try again.");
}

async function findOrCreateFolder(drive, name, parentId) {
  const q = `name = '${name}' and mimeType = '${FOLDER_MIME}' and trashed = false and '${parentId}' in parents`;
  const found = await drive.files.list({ q, fields: "files(id,name)", pageSize: 10, spaces: "drive" });
  const first = found.data?.files?.[0];
  if (first) return first.id;
  const created = await drive.files.create({
    requestBody: { name, mimeType: FOLDER_MIME, parents: [parentId] },
    fields: "id",
  });
  return created.data.id;
}

// Cache the promise so concurrent first uploads share one lookup; evict on failure so the next call retries.
function cachedFolder(key, make) {
  if (!folderCache.has(key)) {
    const p = make();
    folderCache.set(key, p);
    p.catch(() => { if (folderCache.get(key) === p) folderCache.delete(key); });
  }
  return folderCache.get(key);
}

function folderIdFor(drive, folder) {
  const root = cachedFolder("Prestar", () => findOrCreateFolder(drive, "Prestar", "root"));
  return cachedFolder(folder, async () => findOrCreateFolder(drive, folder, await root));
}

export async function uploadToDrive({ buffer, name, mimeType, folder }) {
  if (!FOLDERS.has(folder)) throw makeError(500, "Unknown storage folder.");
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw makeError(500, "Nothing to upload.");
  const drive = getClient();
  const create = async () => (await drive.files.create({
    requestBody: { name, parents: [await folderIdFor(drive, folder)] },
    media: { mimeType, body: Readable.from([buffer]) },
    fields: "id,size",
  })).data;
  let created;
  try {
    try {
      created = await create();
    } catch (err) {
      if (!isNotFound(err)) throw err;
      // The cached folder was deleted in Drive: look the folders up again once.
      folderCache.clear();
      created = await create();
    }
  } catch (err) {
    throw mapError("upload", err);
  }
  if (created.size != null && Number(created.size) !== buffer.length) {
    await deleteFromDrive(created.id);
    console.error(`[Drive] upload failed: size mismatch (${created.size} vs ${buffer.length})`);
    throw makeError(502, "Could not reach file storage. Please try again.");
  }
  return created.id;
}

export async function downloadFromDrive(fileId) {
  const drive = getClient();
  try {
    const res = await drive.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
    return Buffer.from(res.data);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw mapError("download", err);
  }
}

export async function deleteFromDrive(fileId) {
  try {
    await getClient().files.delete({ fileId });
    return true;
  } catch (err) {
    if (!isNotFound(err)) console.warn(`[Drive] delete failed: ${err?.message}`);
    return false;
  }
}
