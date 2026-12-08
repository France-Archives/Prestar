// Xendit Payment Sessions API (https://api.xendit.co). Tests inject a fake with setXenditClient.
import "../config/config.js"; // ensures dotenv is loaded before reading env vars

const BASE_URL = "https://api.xendit.co";
export const SESSION_ID_PATTERN = /^ps-[A-Za-z0-9_-]{1,64}$/;

let injected = null;

export function isXenditConfigured() {
  return Boolean(injected) || Boolean((process.env.XENDIT_SECRET_KEY || "").trim());
}

export function setXenditClient(client) {
  injected = client || null;
}

export function xenditError(status, code, message = code) {
  return Object.assign(new Error(message), { status, code, xendit: true });
}

async function call(method, path, body) {
  const key = (process.env.XENDIT_SECRET_KEY || "").trim();
  if (!key) throw xenditError(503, "NOT_CONFIGURED", "Online payment is not configured.");
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw xenditError(0, "NETWORK", `Could not reach Xendit (${err?.name || "error"}).`);
  }
  let json = null;
  try { json = await res.json(); } catch { /* empty or non-JSON body */ }
  if (!res.ok) throw xenditError(res.status, json?.error_code || "UNKNOWN", json?.message || `Xendit returned ${res.status}.`);
  return json;
}

function sessionPath(id) {
  if (typeof id !== "string" || !SESSION_ID_PATTERN.test(id)) throw xenditError(400, "INVALID_SESSION_ID", "Invalid payment session id.");
  return `/sessions/${id}`;
}

export async function createSession(body) {
  return (injected || { createSession: (b) => call("POST", "/sessions", b) }).createSession(body);
}

export async function getSession(id) {
  const path = sessionPath(id);
  return (injected || { getSession: () => call("GET", path) }).getSession(id);
}

export async function cancelSession(id) {
  const path = sessionPath(id);
  return (injected || { cancelSession: () => call("POST", `${path}/cancel`, {}) }).cancelSession(id);
}
