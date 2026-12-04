// Server/utils/libraryDate.js
// Calendar-day decisions (due dates, overdue, COR validity, suspensions, terms) use the library's
// local date, not the UTC date: in Asia/Manila the UTC date is a day behind from 00:00 to 08:00.
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

export const LIBRARY_TZ = process.env.LIBRARY_TZ || "Asia/Manila";

// en-CA formats as YYYY-MM-DD; an unknown LIBRARY_TZ throws here, at start-up.
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: LIBRARY_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** The library-local calendar date (YYYY-MM-DD) of an instant. */
export function libraryDate(at = new Date()) {
  return dayFormat.format(at instanceof Date ? at : new Date(at));
}

/** Today's date (YYYY-MM-DD) in the library's time zone. */
export function todayInLibraryTz() {
  return libraryDate(new Date());
}

const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone: LIBRARY_TZ, timeZoneName: "longOffset" });

/** The instant a library-local calendar day (YYYY-MM-DD) starts, e.g. 2026-12-05 -> 2026-12-04T16:00:00Z in Manila. */
export function startOfLibraryDay(dateStr = todayInLibraryTz()) {
  const noonUtc = new Date(`${dateStr}T12:00:00Z`);
  // "GMT+08:00", or plain "GMT" for UTC
  const offset = offsetFormat.formatToParts(noonUtc).find((p) => p.type === "timeZoneName").value.replace("GMT", "") || "Z";
  return new Date(`${dateStr}T00:00:00${offset}`);
}

/** YYYY-MM-DD plus a number of calendar days (negative goes back). */
export function addDays(dateStr, days) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole calendar days from one YYYY-MM-DD to another (positive when `to` is later). */
export function daysBetween(fromStr, toStr) {
  const from = Date.parse(`${String(fromStr).slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${String(toStr).slice(0, 10)}T00:00:00Z`);
  return Math.round((to - from) / 86400000);
}
