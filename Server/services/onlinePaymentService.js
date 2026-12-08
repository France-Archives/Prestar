// Server/services/onlinePaymentService.js
// Online fine payment through Xendit Payment Sessions. Money state changes ONLY in settleSession,
// from a session that was just re-fetched from Xendit (never from a request body).
import { Op } from "sequelize";
import { Payment, Penalty, BorrowedBook, BorrowRequest, Book, User } from "../models/index.js";
import { BorrowFlowError } from "./borrowFlowService.js";
import { createNotification } from "./notificationService.js";
import withActor from "../utils/withActor.js";
import { onlineFee, ONLINE_FEE_PERCENT, ONLINE_FEE_FIXED } from "../config/libraryRules.js";
import { isXenditConfigured, createSession, getSession, cancelSession } from "../utils/xenditClient.js";

export { onlineFee };

const UNAVAILABLE = "Online payment is not available right now. You can pay in cash at the library counter.";
const BAD_GATEWAY = "Could not reach the payment service. Please try again.";
const REUSE_MIN_TTL = 300; // seconds a session must still have to be handed to the student again

const money = (n) => Number(n).toFixed(2);
const centavos = (n) => Math.round(Number(n) * 100);

export function onlinePaymentInfo() {
  return { enabled: isXenditConfigured(), feePercent: ONLINE_FEE_PERCENT, feeFixed: ONLINE_FEE_FIXED };
}

function mapXenditError(err) {
  if (!err?.xendit) return err;
  if (err.code === "NOT_CONFIGURED") return new BorrowFlowError(503, "ONLINE_PAYMENT_UNAVAILABLE", UNAVAILABLE);
  if ([401, 403].includes(err.status) || err.code === "INVALID_API_KEY") {
    console.error("[Xendit] The secret key was refused. Check XENDIT_SECRET_KEY.");
    return new BorrowFlowError(503, "ONLINE_PAYMENT_UNAVAILABLE", UNAVAILABLE);
  }
  console.error(`[Xendit] request failed: ${err.status} ${err.code}`);
  return new BorrowFlowError(502, "PAYMENT_SERVICE_ERROR", BAD_GATEWAY);
}

const markFailed = (payment, actorId, remarks = null) =>
  withActor(actorId, (transaction) =>
    Payment.update(
      { payment_status: "Failed", ...(remarks ? { remarks } : {}) },
      { where: { payment_id: payment.payment_id, payment_status: "Pending" }, transaction },
    ));

/**
 * Applies a Xendit session (freshly fetched from Xendit) to its payment. Idempotent.
 */
export async function settleSession(session, actorId = null) {
  const ref = session?.payment_session_id;
  const found = ref ? await Payment.findOne({ where: { transaction_reference: ref } }) : null;
  if (!found) return { ignored: true };

  return withActor(actorId, async (transaction) => {
    // Penalty first, then payment: the same order as the cash, waive and void flows.
    const penalty = await Penalty.findByPk(found.penalty_id, { transaction, lock: true });
    const payment = await Payment.findByPk(found.payment_id, { transaction, lock: true });
    if (payment.payment_status !== "Pending") return { settled: false, status: payment.payment_status };

    if (session.status === "EXPIRED" || session.status === "CANCELED") {
      await payment.update({ payment_status: "Failed" }, { transaction });
      return { settled: true, status: "Failed" };
    }
    if (session.status !== "COMPLETED") return { settled: false, status: "Pending" };

    const fine = Number(payment.amount);
    const fee = Number(payment.fee_amount);
    const expected = centavos(fine + fee);
    if (centavos(session.amount) !== expected || session.currency !== "PHP") {
      const remarks = `Amount mismatch: Xendit reported ₱${money(session.amount)}, expected ₱${(expected / 100).toFixed(2)}`;
      console.error(`[Xendit] payment ${payment.payment_id}: ${remarks}`);
      await payment.update({ remarks }, { transaction });
      return { settled: false, status: "Pending", mismatch: true };
    }

    const paidAt = new Date();
    if (penalty.status !== "Unpaid") {
      const remarks = `Paid online after the fine was already settled — refund ₱${(expected / 100).toFixed(2)} in the Xendit dashboard.`;
      console.error(`[Xendit] payment ${payment.payment_id}: ${remarks}`);
      await payment.update({ payment_status: "Completed", paid_at: paidAt, remarks }, { transaction });
      return { settled: true, status: "Completed", alreadySettled: true };
    }

    await payment.update({ payment_status: "Completed", paid_at: paidAt }, { transaction });
    await penalty.update({ status: "Paid" }, { transaction });

    const borrow = await BorrowedBook.findByPk(penalty.borrow_id, {
      attributes: ["borrow_id"],
      include: [
        { model: Book, as: "book", attributes: ["title"] },
        { model: BorrowRequest, as: "request", attributes: ["user_id"] },
      ],
      transaction,
    });
    if (borrow?.request?.user_id) {
      await createNotification({
        userId: borrow.request.user_id,
        type: "FINE_PAYMENT_RECORDED",
        title: "Payment received",
        message: `Online payment of ₱${money(fine)} (+ ₱${money(fee)} fee) received for "${borrow.book?.title || "your borrowed book"}". Reference ${payment.receipt_no}.`,
        relatedEntityType: "PENALTY",
        relatedEntityId: penalty.penalty_id,
        transaction,
      });
    }
    return { settled: true, status: "Completed" };
  });
}

function buildBody({ penalty, fee, referenceId, user }) {
  const fine = Number(penalty.amount);
  const base = (process.env.APP_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  const names = {};
  if (user.first_name) names.given_names = user.first_name;
  if (user.last_name) names.surname = user.last_name;
  return {
    reference_id: referenceId,
    session_type: "PAY",
    mode: "PAYMENT_LINK",
    amount: centavos(fine + fee) / 100,
    currency: "PHP",
    country: "PH",
    customer: {
      type: "INDIVIDUAL",
      reference_id: referenceId,
      email: user.email,
      individual_detail: names,
    },
    description: `Prestar library fine #${penalty.penalty_id}: ₱${money(fine)} + online fee ₱${money(fee)}`,
    // Xendit only accepts https return links.
    ...(base.startsWith("https://")
      ? {
          success_return_url: `${base}/app/penalties?payment=done&fine=${penalty.penalty_id}`,
          cancel_return_url: `${base}/app/penalties?payment=cancelled&fine=${penalty.penalty_id}`,
        }
      : {}),
  };
}

const startResult = (payment, session) => ({
  checkoutUrl: session.payment_link_url,
  paymentId: String(payment.payment_id),
  amount: Number(payment.amount),
  fee: Number(payment.fee_amount),
  total: centavos(Number(payment.amount) + Number(payment.fee_amount)) / 100,
  expiresAt: session.expires_at || null,
});

function assertHttps(url) {
  if (typeof url !== "string" || !url.startsWith("https://")) {
    console.error("[Xendit] checkout link is not an https URL.");
    throw new BorrowFlowError(502, "PAYMENT_SERVICE_ERROR", BAD_GATEWAY);
  }
  return url;
}

// One pass of the start flow under the penalty lock. Returns a result, or { settle: session } when
// the open session turned out to be paid (settling needs the lock, so it happens after this commits).
async function startAttempt(penaltyId, userId) {
  return withActor(userId, async (transaction) => {
    const penalty = await Penalty.findByPk(penaltyId, { transaction, lock: true });
    if (penalty.status !== "Unpaid") throw new BorrowFlowError(409, "INVALID_STATE", `This fine is already ${penalty.status.toLowerCase()}.`);

    const open = await Payment.findOne({
      where: { penalty_id: penaltyId, payment_method: "Online", payment_status: "Pending" },
      transaction,
    });
    if (open) {
      const session = await getSession(open.transaction_reference).catch((err) => {
        // Xendit doesn't know it (e.g. test keys swapped for live ones): treat it as expired.
        if (err?.xendit && err.status === 404) return { status: "EXPIRED" };
        throw err;
      });
      if (session.status === "COMPLETED") return { settle: session };
      if (session.status === "ACTIVE" && Number(session.expires_ttl) > REUSE_MIN_TTL) {
        return { result: startResult(open, { ...session, payment_link_url: assertHttps(session.payment_link_url) }) };
      }
      if (session.status === "ACTIVE") {
        try {
          await cancelSession(open.transaction_reference);
        } catch (err) {
          if (err?.xendit && err.status === 422) return { settle: await getSession(open.transaction_reference) };
          throw err;
        }
      }
      await open.update({ payment_status: "Failed" }, { transaction });
    }

    const user = await User.findByPk(userId, { attributes: ["email", "first_name", "last_name"], transaction });
    const fee = onlineFee(penalty.amount);
    const referenceId = `PF${penalty.penalty_id}T${Date.now()}`;
    const session = await createSession(buildBody({ penalty, fee, referenceId, user }));
    try {
      assertHttps(session.payment_link_url);
      const payment = await Payment.create(
        {
          penalty_id: penalty.penalty_id,
          amount: penalty.amount,
          fee_amount: fee,
          payment_method: "Online",
          payment_status: "Pending",
          transaction_reference: session.payment_session_id,
          receipt_no: referenceId,
          remarks: null,
        },
        { transaction },
      );
      return { result: startResult(payment, session) };
    } catch (err) {
      await cancelSession(session.payment_session_id).catch(() => {});
      throw err;
    }
  });
}

/**
 * POST /api/fines/:id/pay-online — opens (or reuses) a Xendit checkout for the student's own fine.
 */
export async function startOnlinePayment(penaltyId, userId) {
  const id = Number(penaltyId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new BorrowFlowError(400, "VALIDATION_ERROR", "Penalty ID must be a positive integer.");
  }
  const notFound = new BorrowFlowError(404, "NOT_FOUND", "We could not find that fine.");
  const penalty = await Penalty.findByPk(id, {
    include: [{ model: BorrowedBook, as: "borrow", include: [{ model: BorrowRequest, as: "request", attributes: ["user_id"] }] }],
  });
  if (!penalty || String(penalty.borrow?.request?.user_id) !== String(userId)) throw notFound;
  if (penalty.status !== "Unpaid") throw new BorrowFlowError(409, "INVALID_STATE", `This fine is already ${penalty.status.toLowerCase()}.`);
  if (!isXenditConfigured()) throw new BorrowFlowError(503, "ONLINE_PAYMENT_UNAVAILABLE", UNAVAILABLE);

  try {
    // A second pass is only needed when the open session had expired or was cancelled meanwhile.
    for (let pass = 0; pass < 2; pass += 1) {
      const out = await startAttempt(id, userId);
      if (out.result) return out.result;
      await settleSession(out.settle, userId);
      if ((await Penalty.findByPk(id)).status !== "Unpaid") {
        throw new BorrowFlowError(409, "INVALID_STATE", "This fine is already paid.");
      }
    }
  } catch (err) {
    throw mapXenditError(err);
  }
  throw new BorrowFlowError(502, "PAYMENT_SERVICE_ERROR", BAD_GATEWAY);
}

/**
 * Called when the student opens the fines page: confirms any checkout that finished without a webhook.
 * Never throws; the page must load.
 */
export async function refreshPendingForStudent(userId) {
  if (!isXenditConfigured()) return;
  try {
    const pending = await Payment.findAll({
      where: { payment_method: "Online", payment_status: "Pending" },
      include: [{
        model: Penalty, as: "penalty", required: true, attributes: ["penalty_id"],
        include: [{
          model: BorrowedBook, as: "borrow", required: true, attributes: ["borrow_id"],
          include: [{ model: BorrowRequest, as: "request", required: true, attributes: ["request_id"], where: { user_id: userId } }],
        }],
      }],
      limit: 5,
    });
    for (const payment of pending) {
      try {
        await settleSession(await getSession(payment.transaction_reference), userId);
      } catch (err) {
        if (err?.xendit && err.status === 404) {
          await markFailed(payment, userId, "Closed: Xendit has no such session");
          continue;
        }
        console.error(`[Xendit] could not refresh payment ${payment.payment_id}: ${err?.code || err?.message}`);
      }
    }
  } catch (err) {
    console.error(`[Xendit] could not refresh pending payments: ${err?.message}`);
  }
}

/**
 * Inside the staff cash/waive transaction, after the penalty row is locked: a checkout the student
 * opened after stopOnlinePayment ran must not stay payable on a fine settled another way.
 */
export async function assertNoOpenCheckout(penaltyId, transaction) {
  const open = await Payment.count({ where: { penalty_id: penaltyId, payment_method: "Online", payment_status: "Pending" }, transaction });
  if (open) throw new BorrowFlowError(409, "CONFLICT", "The student just started an online payment for this fine. Try again in a moment.");
}

/**
 * Before staff record cash or waive a fine: close the student's open online checkout so the fine
 * cannot be settled twice. Refuses (503) if Xendit cannot be reached.
 */
export async function stopOnlinePayment(penaltyId, actorId = null) {
  const pending = await Payment.findOne({
    where: { penalty_id: penaltyId, payment_method: "Online", payment_status: "Pending" },
  });
  if (!pending) return;
  if (!isXenditConfigured()) {
    await markFailed(pending, actorId, "Closed: online payment turned off");
    return;
  }
  const unreachable = new BorrowFlowError(503, "PAYMENT_SERVICE_ERROR", "Could not reach Xendit to stop the student's online payment. Try again in a moment.");
  try {
    await cancelSession(pending.transaction_reference);
    await markFailed(pending, actorId);
  } catch (err) {
    if (!err?.xendit) throw err;
    if (err.status === 404) {
      await markFailed(pending, actorId, "Closed: Xendit has no such session");
    } else if (err.status === 422 && err.code === "INVALID_SESSION_STATUS") {
      let session;
      try { session = await getSession(pending.transaction_reference); } catch { throw unreachable; }
      await settleSession(session, actorId);
      const after = await Penalty.findByPk(penaltyId);
      if (after.status === "Paid") {
        throw new BorrowFlowError(409, "CONFLICT", `This fine was just paid online (reference ${pending.receipt_no}).`);
      }
      const row = await Payment.findByPk(pending.payment_id);
      if (row.payment_status === "Pending") throw unreachable;
    } else {
      throw unreachable;
    }
  }
}
