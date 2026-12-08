// Server/routes/xenditRoutes.js — Xendit webhook. No auth middleware: the callback token is the credential.
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { getSession, SESSION_ID_PATTERN } from "../utils/xenditClient.js";
import { settleSession } from "../services/onlinePaymentService.js";

const router = Router();

function tokenMatches(header) {
  const expected = process.env.XENDIT_WEBHOOK_TOKEN || "";
  if (!expected || typeof header !== "string") return false;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

router.post("/webhook", async (req, res, next) => {
  if (!tokenMatches(req.get("x-callback-token"))) return res.status(401).json({ error: "Invalid callback token." });
  const id = req.body?.data?.payment_session_id;
  if (typeof id !== "string" || !SESSION_ID_PATTERN.test(id)) return res.status(400).json({ error: "Missing payment session id." });
  try {
    // The body is only a hint: the status and amount come from Xendit itself.
    let session;
    try {
      session = await getSession(id);
    } catch (err) {
      if (err?.xendit && err.status === 404) return res.status(200).json({ ignored: true });
      if (err?.xendit) return res.status(502).json({ error: "Could not reach Xendit." });
      throw err;
    }
    const result = await settleSession(session);
    return res.status(200).json(result.ignored ? { ignored: true } : { ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
