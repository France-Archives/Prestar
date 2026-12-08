// One-time move of old COR files (Server/storage/cor) and Supabase book covers to Google Drive.
// Usage: npm run migrate:drive:dry (report only), then npm run migrate:drive
import "../config/config.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Op } from "sequelize";
import { Book, StudentVerification, sequelize } from "../models/index.js";
import { deleteFromDrive, isDriveConfigured, toDriveRef, uploadToDrive } from "../utils/driveStorage.js";
import { detectFileSignature } from "../utils/fileStorage.js";

const DEFAULT_COR_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../storage/cor");
const notDrive = (col) => ({ [col]: { [Op.and]: [{ [Op.ne]: null }, { [Op.notLike]: "drive:%" }] } });

// Storage path inside the bucket, or null when the value is not a Supabase file of this bucket.
function supabasePath(value, bucket) {
  const marker = `/${bucket}/`;
  const i = value.indexOf(marker);
  const raw = i !== -1 ? value.slice(i + marker.length).split("?")[0] : value.startsWith("covers/") ? value.split("?")[0] : "";
  if (!raw) return null;
  // URLs store spaces as %20; Supabase remove() needs the real name and ignores unknown ones silently.
  try { return decodeURIComponent(raw); } catch { return raw; }
}

export async function migrateToDrive({ dryRun = false, corDir = DEFAULT_COR_DIR, supabase = null, bucket = "book-covers", log = console.log, userIds, bookIds } = {}) {
  const cor = { migrated: 0, wouldMigrate: 0, missing: 0, invalid: 0, failed: 0, skippedChanged: 0 };
  const covers = { migrated: 0, wouldMigrate: 0, external: 0, skippedNoSupabase: 0, invalid: 0, failed: 0, skippedChanged: 0 };

  // Upload, switch the row only if it still has the old value, and report whether it did.
  // The caller deletes the old copy only on "updated".
  async function moveToDrive(Model, idCol, id, col, oldValue, { buffer, name, mimeType, folder }) {
    const fileId = await uploadToDrive({ buffer, name, mimeType, folder });
    try {
      const [count] = await Model.update({ [col]: toDriveRef(fileId) }, { where: { [idCol]: id, [col]: oldValue } });
      if (count === 1) return "updated";
    } catch (err) {
      await deleteFromDrive(fileId);
      throw err;
    }
    await deleteFromDrive(fileId);
    return "changed";
  }

  const corWhere = { ...notDrive("proof_file"), ...(userIds ? { user_id: userIds } : {}) };
  for (const row of await StudentVerification.findAll({ where: corWhere, order: [["verification_id", "ASC"]] })) {
    const old = row.proof_file;
    const base = path.basename(old);
    const file = path.join(corDir, base);
    try {
      if (!base || !fs.existsSync(file) || !fs.statSync(file).isFile()) { cor.missing++; log(`COR ${row.verification_id}: file not found (${base})`); continue; }
      const buffer = fs.readFileSync(file);
      const sig = detectFileSignature(buffer);
      if (!sig) { cor.invalid++; log(`COR ${row.verification_id}: not a JPEG/PNG/WebP (${base})`); continue; }
      if (dryRun) { cor.wouldMigrate++; continue; }
      const result = await moveToDrive(StudentVerification, "verification_id", row.verification_id, "proof_file", old, { buffer, name: base, mimeType: sig.mimeType, folder: "COR" });
      if (result === "changed") { cor.skippedChanged++; log(`COR ${row.verification_id}: row changed meanwhile, skipped`); continue; }
      // Several rows can share one file: keep it until the last of them has moved.
      if (await StudentVerification.count({ where: { proof_file: old } }) === 0) {
        try { fs.unlinkSync(file); } catch (err) { log(`COR ${row.verification_id}: moved, but could not delete ${base}: ${err.message}`); }
      }
      cor.migrated++;
    } catch (err) {
      cor.failed++;
      log(`COR ${row.verification_id}: failed (${err.message})`);
    }
  }

  const bookWhere = { ...notDrive("cover_image"), ...(bookIds ? { book_id: bookIds } : {}) };
  for (const book of await Book.findAll({ where: bookWhere, order: [["book_id", "ASC"]] })) {
    const old = book.cover_image;
    const storagePath = supabasePath(old, bucket);
    if (!storagePath) { covers.external++; continue; }
    if (!supabase) { covers.skippedNoSupabase++; continue; }
    if (dryRun) { covers.wouldMigrate++; continue; }
    try {
      const { data, error } = await supabase.storage.from(bucket).download(storagePath);
      if (error || !data) throw new Error(`Supabase download failed: ${error?.message || "no data"}`);
      const buffer = Buffer.from(await data.arrayBuffer());
      const sig = detectFileSignature(buffer);
      if (!sig) { covers.invalid++; log(`Book ${book.book_id}: cover is not a JPEG/PNG/WebP`); continue; }
      const result = await moveToDrive(Book, "book_id", book.book_id, "cover_image", old, { buffer, name: path.basename(storagePath), mimeType: sig.mimeType, folder: "Covers" });
      if (result === "changed") { covers.skippedChanged++; log(`Book ${book.book_id}: row changed meanwhile, skipped`); continue; }
      // Several books can share one cover: keep it until the last of them has moved.
      if (await Book.count({ where: { cover_image: old } }) === 0) {
        const { error: rmError } = await supabase.storage.from(bucket).remove([storagePath]);
        if (rmError) log(`Book ${book.book_id}: moved, but could not remove ${storagePath} from Supabase: ${rmError.message}`);
      }
      covers.migrated++;
    } catch (err) {
      covers.failed++;
      log(`Book ${book.book_id}: failed (${err.message})`);
    }
  }

  // Local files no row points to any more. Reported only, never deleted.
  const still = new Set((await StudentVerification.findAll({ where: notDrive("proof_file"), attributes: ["proof_file"], raw: true })).map((r) => path.basename(r.proof_file)));
  const orphans = fs.existsSync(corDir) ? fs.readdirSync(corDir).filter((f) => !f.startsWith(".") && !still.has(f) && fs.statSync(path.join(corDir, f)).isFile()).sort() : [];

  log(`${dryRun ? "DRY RUN (nothing changed)" : "Migration finished"}`);
  log(`COR photos: ${JSON.stringify(cor)}`);
  log(`Book covers: ${JSON.stringify(covers)}`);
  log(`Local files no row uses (not deleted): ${orphans.length}${orphans.length ? ` -> ${orphans.slice(0, 20).join(", ")}${orphans.length > 20 ? ", ..." : ""}` : ""}`);
  return { dryRun, cor, covers, orphans, failed: cor.failed + covers.failed };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  try {
    if (!dryRun && !isDriveConfigured()) {
      console.error("Google Drive is not configured. Set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN in Server/.env first.");
      process.exitCode = 1;
      return;
    }
    let supabase = null;
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) {
      const { createClient } = await import("@supabase/supabase-js");
      supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    } else {
      console.log("Supabase is not configured: old book covers will be skipped.");
    }
    const result = await migrateToDrive({ dryRun, supabase, bucket: process.env.SUPABASE_BUCKET || "book-covers" });
    if (result.failed > 0) process.exitCode = 1;
  } catch (err) {
    console.error(`Migration stopped: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
