// Server/config/libraryRules.js
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

function positiveInteger(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function nonNegativeInteger(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer.`);
  }
  return parsed;
}

// The `let` limits below are live ES-module bindings: env gives the default, and the admin's
// saved values (system_settings, see services/settingsService.js) overwrite them at runtime.
export let PICKUP_WINDOW_DAYS = positiveInteger("PICKUP_WINDOW_DAYS", 3);
export let RESERVATION_HOLD_DAYS = positiveInteger("RESERVATION_HOLD_DAYS", 3);
export const MAX_REQUEST_DAYS = positiveInteger("MAX_REQUEST_DAYS", 60);
// Loan length used when a request has none of its own (e.g. a reservation made before requested_days was stored).
export const DEFAULT_LOAN_DAYS = positiveInteger("DEFAULT_LOAN_DAYS", 7);
export let MAX_ACTIVE_BORROWS = positiveInteger("MAX_ACTIVE_BORROWS", 10);
export let MAX_COPIES_PER_BOOK = positiveInteger("MAX_COPIES_PER_BOOK", 2);
export let RENEWAL_LIMIT = positiveInteger("RENEWAL_LIMIT", 1);
// Borrowing and renewal are blocked once a loan is MORE than this many days overdue (no late fine).
export let OVERDUE_GRACE_DAYS = positiveInteger("OVERDUE_GRACE_DAYS", 3);
// Lost-book fine (pesos) charged when the book has no price recorded.
export let LOST_BOOK_FINE_DEFAULT = positiveInteger("LOST_BOOK_FINE_DEFAULT", 500);
// Damage fines (pesos) for a copy returned with minor / major damage.
export let DAMAGE_FINE_MINOR = positiveInteger("DAMAGE_FINE_MINOR", 100);
export let DAMAGE_FINE_MAJOR = positiveInteger("DAMAGE_FINE_MAJOR", 200);
// Fee the student pays on top of a fine paid online: percent of the fine plus a fixed amount (pesos).
export let ONLINE_FEE_PERCENT = nonNegativeInteger("ONLINE_FEE_PERCENT", 3);
export let ONLINE_FEE_FIXED = nonNegativeInteger("ONLINE_FEE_FIXED", 10);
// Demo tools switch (0 off, 1 on): lets an admin simulate due dates on active loans. Never read from env.
export let DEMO_TOOLS = 0;

// Online payment fee for a fine, to the centavo (half up). Work in centavos to avoid float drift.
export function onlineFee(amount) {
  const centavos = Math.round(Number(amount) * 100);
  return Math.round(centavos * ONLINE_FEE_PERCENT / 100 + ONLINE_FEE_FIXED * 100) / 100;
}

// Admin-editable settings. Keys match the client's POLICY_SETTINGS.
export const EDITABLE_SETTINGS = {
  MAX_ACTIVE_COMMITMENTS: {
    min: 1, max: 50, description: "Max active commitments per student (requests, loans and reservations).",
    get: () => MAX_ACTIVE_BORROWS, set: (v) => { MAX_ACTIVE_BORROWS = v; },
  },
  MAX_ACTIVE_SAME_TITLE: {
    min: 1, max: 10, description: "Max active commitments for the same title.",
    get: () => MAX_COPIES_PER_BOOK, set: (v) => { MAX_COPIES_PER_BOOK = v; },
  },
  PICKUP_HOLD_DAYS: {
    min: 1, max: 14, description: "Days an approved request is held for pickup.",
    get: () => PICKUP_WINDOW_DAYS, set: (v) => { PICKUP_WINDOW_DAYS = v; },
  },
  RESERVATION_HOLD_DAYS: {
    min: 1, max: 14, description: "Days an offered copy is held for the next student in the queue.",
    get: () => RESERVATION_HOLD_DAYS, set: (v) => { RESERVATION_HOLD_DAYS = v; },
  },
  OVERDUE_GRACE_DAYS: {
    min: 0, max: 14, description: "Borrowing and renewal are blocked when a loan is MORE than this many days overdue.",
    get: () => OVERDUE_GRACE_DAYS, set: (v) => { OVERDUE_GRACE_DAYS = v; },
  },
  RENEWAL_LIMIT: {
    min: 0, max: 5, description: "Renewals allowed per loan.",
    get: () => RENEWAL_LIMIT, set: (v) => { RENEWAL_LIMIT = v; },
  },
  LOST_BOOK_FINE_DEFAULT: {
    min: 1, max: 100000, description: "Lost-book fine (pesos) charged when the book has no price recorded.",
    get: () => LOST_BOOK_FINE_DEFAULT, set: (v) => { LOST_BOOK_FINE_DEFAULT = v; },
  },
  DAMAGE_FINE_MINOR: {
    min: 1, max: 100000, description: "Fine (pesos) for a copy returned with minor damage.",
    get: () => DAMAGE_FINE_MINOR, set: (v) => { DAMAGE_FINE_MINOR = v; },
  },
  DAMAGE_FINE_MAJOR: {
    min: 1, max: 100000, description: "Fine (pesos) for a copy returned with major damage.",
    get: () => DAMAGE_FINE_MAJOR, set: (v) => { DAMAGE_FINE_MAJOR = v; },
  },
  ONLINE_FEE_PERCENT: {
    min: 0, max: 20, description: "Percent added on top of a fine paid online.",
    get: () => ONLINE_FEE_PERCENT, set: (v) => { ONLINE_FEE_PERCENT = v; },
  },
  ONLINE_FEE_FIXED: {
    min: 0, max: 500, description: "Fixed amount (pesos) added on top of a fine paid online.",
    get: () => ONLINE_FEE_FIXED, set: (v) => { ONLINE_FEE_FIXED = v; },
  },
  DEMO_TOOLS: {
    min: 0, max: 1, description: "Demo tools: lets admins simulate due dates on active loans (1 = on, 0 = off).",
    get: () => DEMO_TOOLS, set: (v) => { DEMO_TOOLS = v; },
  },
};

export const BORROWABLE_COPY_WHERE = Object.freeze({
  status: "Available",
  condition_status: "Good",
});
