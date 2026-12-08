// Run after setting XENDIT_SECRET_KEY: npm run xendit:check
import "../config/config.js";
import { isXenditConfigured, createSession, cancelSession } from "../utils/xenditClient.js";

function fail(message) {
  console.error(`Xendit check FAILED: ${message}`);
  process.exit(1);
}

if (!isXenditConfigured()) fail("not configured. Set XENDIT_SECRET_KEY in Server/.env.");

const ref = `PRESTARCHECK${Date.now()}`;
let id;
try {
  const session = await createSession({
    reference_id: ref, session_type: "PAY", mode: "PAYMENT_LINK", amount: 20, currency: "PHP", country: "PH",
    customer: {
      type: "INDIVIDUAL", reference_id: ref, email: "check@example.com",
      individual_detail: { given_names: "Prestar", surname: "Check" },
    },
    description: "Prestar Xendit connection check",
  });
  id = session.payment_session_id;
  console.log(`Checkout link: ${session.payment_link_url}`);
  await cancelSession(id);
  console.log("Xendit OK");
} catch (err) {
  if (id) await cancelSession(id).catch(() => {});
  fail([401, 403].includes(err.status) || err.code === "INVALID_API_KEY"
    ? "Xendit refused the secret key. Check XENDIT_SECRET_KEY (and that it has Money-in write permission)."
    : `Xendit could not be used (${err.status ?? ""} ${err.code || err.message}).`);
}
