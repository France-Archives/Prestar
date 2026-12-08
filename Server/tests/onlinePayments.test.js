// Server/tests/onlinePayments.test.js
// Online fine payment through Xendit (the in-memory fake from tests/setup/fakeXendit.js).
import assert from "node:assert/strict";
import { describe, it, before, after, beforeEach, mock } from "node:test";
import { Op } from "sequelize";
import {
  Author, Book, BookCopy, BorrowedBook, BorrowRequest, Category, Notification, Payment, Penalty,
  Student, StudentVerification, User,
} from "../models/index.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import { recordCashPayment } from "../services/penaltyPaymentService.js";
import { onlineFee } from "../config/libraryRules.js";
import { EDITABLE_SETTINGS } from "../config/libraryRules.js";
import { setXenditClient, getSession, cancelSession, createSession } from "../utils/xenditClient.js";
import { fakeXendit } from "./setup/fakeXendit.js";
import generateToken from "../utils/generateToken.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";
import app from "../app.js";

const WEBHOOK_TOKEN = "test-webhook-token";

async function request(method, url, { token, body = null, headers = {} } = {}) {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  } finally {
    server.close();
  }
}

const stamp = Date.now();

describe("Online payments (Xendit)", () => {
  let admin, librarian, adminToken, librarianToken, author, category, book;
  const users = [];
  const borrows = [];
  let seq = 0;

  async function makeFine(amount = 100, status = "Unpaid") {
    seq += 1;
    const user = await User.create({
      email: `online_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "x", role: "Student", status: "Active",
      first_name: "Juan", last_name: `Cruz${seq}`, email_verified: true,
    });
    users.push(user);
    await Student.create({ user_id: user.user_id, student_number: `OP-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 1 });
    const term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: user.user_id, term_id: term.term_id, proof_file: "cor.png", status: "Approved",
      reviewed_by: librarian.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -10), valid_until: term.end_date,
    });
    const copy = await BookCopy.create({ book_id: book.book_id, accession_no: `OP-${stamp}-${seq}`, status: "Available", condition_status: "Good" });
    const req = await BorrowRequest.create({ user_id: user.user_id, book_id: book.book_id, requested_days: 7, status: "Fulfilled" });
    const loan = await BorrowedBook.create({
      request_id: req.request_id, book_id: book.book_id, copy_id: copy.copy_id, status: "Returned",
      borrow_date: new Date(Date.now() - 10 * 86400000), due_date: addDays(todayInLibraryTz(), -3), issued_by: librarian.user_id,
    });
    borrows.push(loan);
    const penalty = await Penalty.create({ borrow_id: loan.borrow_id, penalty_type: "Damaged Book", amount, status, reason: "Torn cover", created_by: librarian.user_id });
    return { user, token: generateToken(user), penalty };
  }

  const payOnline = (f) => request("POST", `/api/fines/${f.penalty.penalty_id}/pay-online`, { token: f.token });
  const payments = (f) => Payment.findAll({ where: { penalty_id: f.penalty.penalty_id }, order: [["payment_id", "ASC"]] });
  const creates = () => fakeXendit.calls.filter((c) => c.method === "createSession");
  const webhook = (id, headers = { "x-callback-token": WEBHOOK_TOKEN }) =>
    request("POST", "/api/payments/xendit/webhook", { body: { event: "payment_session.completed", data: { payment_session_id: id, status: "COMPLETED" } }, headers });
  const noticeCount = (f) => Notification.count({ where: { user_id: f.user.user_id, type: "FINE_PAYMENT_RECORDED" } });
  const fineStatus = async (f) => (await Penalty.findByPk(f.penalty.penalty_id)).status;

  before(async () => {
    process.env.XENDIT_WEBHOOK_TOKEN = WEBHOOK_TOKEN;
    admin = await User.create({ email: `online_admin_${stamp}@prestar.edu`, password_hash: "x", role: "Admin", status: "Active", first_name: "Ada", last_name: "Admin", email_verified: true });
    librarian = await User.create({ email: `online_lib_${stamp}@prestar.edu`, password_hash: "x", role: "Librarian", status: "Active", first_name: "Lib", last_name: "Rarian", email_verified: true });
    adminToken = generateToken(admin);
    librarianToken = generateToken(librarian);
    author = await Author.create({ first_name: "Online", last_name: `Author ${stamp}` });
    category = await Category.create({ category_name: `Online ${stamp}` });
    book = await Book.create({ title: `Online Book ${stamp}`, isbn: `OP-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
  });

  beforeEach(() => {
    fakeXendit.reset();
    setXenditClient(fakeXendit);
  });

  after(async () => {
    setXenditClient(fakeXendit);
    const userIds = [...users.map((u) => u.user_id), admin.user_id, librarian.user_id];
    const borrowIds = borrows.map((b) => b.borrow_id);
    const penaltyIds = (await Penalty.findAll({ where: { borrow_id: { [Op.in]: borrowIds } } })).map((p) => p.penalty_id);
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Payment.destroy({ where: { penalty_id: { [Op.in]: penaltyIds } } });
    await Penalty.destroy({ where: { penalty_id: { [Op.in]: penaltyIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowRequest.destroy({ where: { book_id: book.book_id } });
    await BookCopy.destroy({ where: { book_id: book.book_id } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await book.destroy();
    await author.destroy();
    await category.destroy();
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
  });

  it("X1: onlineFee is centavo-exact and follows the settings", async () => {
    assert.equal(onlineFee(100), 13);
    assert.equal(onlineFee(333), 19.99);
    assert.equal(onlineFee(0.1), 10);
    const pct = EDITABLE_SETTINGS.ONLINE_FEE_PERCENT;
    const fixed = EDITABLE_SETTINGS.ONLINE_FEE_FIXED;
    const [oldPct, oldFixed] = [pct.get(), fixed.get()];
    try {
      const a = await request("PATCH", "/api/admin/settings/ONLINE_FEE_PERCENT", { token: adminToken, body: { value: 0 } });
      const b = await request("PATCH", "/api/admin/settings/ONLINE_FEE_FIXED", { token: adminToken, body: { value: 0 } });
      assert.equal(a.status, 200, a.text);
      assert.equal(b.status, 200, b.text);
      assert.equal(onlineFee(100), 0);
      await request("PATCH", "/api/admin/settings/ONLINE_FEE_PERCENT", { token: adminToken, body: { value: 5 } });
      assert.equal(onlineFee(100), 5);
      assert.equal((await request("PATCH", "/api/admin/settings/ONLINE_FEE_PERCENT", { token: adminToken, body: { value: 21 } })).status, 422);
    } finally {
      await request("PATCH", "/api/admin/settings/ONLINE_FEE_PERCENT", { token: adminToken, body: { value: oldPct } });
      await request("PATCH", "/api/admin/settings/ONLINE_FEE_FIXED", { token: adminToken, body: { value: oldFixed } });
    }
    assert.equal(onlineFee(100), oldPct + oldFixed);
    assert.equal(pct.get(), oldPct);
  });

  it("X2: pay-online opens one checkout for fine + fee", async () => {
    const f = await makeFine(100);
    const res = await payOnline(f);
    assert.equal(res.status, 200, res.text);
    assert.match(res.json.checkoutUrl, /^https:\/\//);
    assert.equal(res.json.fee, 13);
    assert.equal(res.json.total, 113);
    assert.equal(creates().length, 1);
    const body = creates()[0].args[0];
    assert.equal(body.amount, 113);
    assert.equal(body.currency, "PHP");
    assert.equal(body.country, "PH");
    assert.equal(body.session_type, "PAY");
    assert.equal(body.mode, "PAYMENT_LINK");
    assert.equal(body.customer.email, f.user.email);
    assert.equal(body.customer.individual_detail.given_names, "Juan");
    assert.equal(body.customer.individual_detail.surname, f.user.last_name);
    assert.match(body.description, /100\.00/);
    assert.match(body.description, /13\.00/);
    assert.equal("items" in body, false);
    const [row, ...rest] = await payments(f);
    assert.equal(rest.length, 0);
    assert.equal(row.payment_status, "Pending");
    assert.equal(row.payment_method, "Online");
    assert.equal(Number(row.amount), 100);
    assert.equal(Number(row.fee_amount), 13);
    assert.equal(row.receipt_no, body.reference_id);
    assert.equal(row.transaction_reference, [...fakeXendit.sessions.keys()][0]);
    assert.equal(res.json.checkoutUrl, fakeXendit.sessions.get(row.transaction_reference).payment_link_url);
  });

  it("X3: a second call while the session is open reuses it", async () => {
    const f = await makeFine(100);
    const first = await payOnline(f);
    const second = await payOnline(f);
    assert.equal(second.status, 200, second.text);
    assert.equal(second.json.checkoutUrl, first.json.checkoutUrl);
    assert.equal(creates().length, 1);
    assert.equal((await payments(f)).length, 1);
  });

  it("X4: a session close to expiry is cancelled and replaced; an expired one is replaced", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [oldId] = [...fakeXendit.sessions.keys()];
    fakeXendit.setTtl(oldId, 200);
    const res = await payOnline(f);
    assert.equal(res.status, 200, res.text);
    assert.equal(fakeXendit.sessions.get(oldId).status, "CANCELED");
    let rows = await payments(f);
    assert.deepEqual(rows.map((r) => r.payment_status), ["Failed", "Pending"]);
    assert.equal(creates().length, 2);

    const [, newId] = [...fakeXendit.sessions.keys()];
    fakeXendit.expire(newId);
    const again = await payOnline(f);
    assert.equal(again.status, 200, again.text);
    rows = await payments(f);
    assert.deepEqual(rows.map((r) => r.payment_status), ["Failed", "Failed", "Pending"]);
    assert.equal(creates().length, 3);
  });

  it("X5: only the owner of an unpaid fine can start a payment", async () => {
    const f = await makeFine(100);
    const other = await makeFine(100);
    assert.equal((await request("POST", `/api/fines/${f.penalty.penalty_id}/pay-online`, { token: other.token })).status, 404);
    assert.equal((await request("POST", `/api/fines/${f.penalty.penalty_id}/pay-online`, { token: librarianToken })).status, 403);
    assert.equal((await request("POST", `/api/fines/${f.penalty.penalty_id}/pay-online`)).status, 401);
    const paid = await makeFine(100, "Paid");
    const waived = await makeFine(100, "Waived");
    assert.equal((await payOnline(paid)).status, 409);
    assert.equal((await payOnline(waived)).status, 409);
    assert.equal((await request("POST", "/api/fines/999999999/pay-online", { token: f.token })).status, 404);
    assert.equal((await request("POST", "/api/fines/abc/pay-online", { token: f.token })).status, 400);
    assert.equal(creates().length, 0);
  });

  it("X6: unavailable or failing Xendit never leaves a row", async () => {
    const f = await makeFine(100);
    const key = process.env.XENDIT_SECRET_KEY;
    process.env.XENDIT_SECRET_KEY = "";
    setXenditClient(null);
    try {
      assert.equal((await payOnline(f)).status, 503);
    } finally {
      setXenditClient(fakeXendit);
      process.env.XENDIT_SECRET_KEY = key ?? "";
    }
    assert.equal((await payments(f)).length, 0);

    fakeXendit.failNext("createSession", fakeXendit.xenditError(500, "SERVER_ERROR"));
    assert.equal((await payOnline(f)).status, 502);
    assert.equal((await payments(f)).length, 0);

    const errors = mock.method(console, "error", () => {});
    try {
      fakeXendit.failNext("createSession", fakeXendit.xenditError(401, "INVALID_API_KEY"));
      assert.equal((await payOnline(f)).status, 503);
      assert.ok(errors.mock.calls.some((c) => /secret key was refused/.test(String(c.arguments[0]))));
    } finally {
      errors.mock.restore();
    }
    assert.equal((await payments(f)).length, 0);
  });

  it("X7: five simultaneous clicks make one checkout", async () => {
    const f = await makeFine(100);
    const results = await Promise.all(Array.from({ length: 5 }, () => payOnline(f)));
    assert.ok(results.every((r) => r.status === 200), results.map((r) => r.text).join());
    assert.equal(new Set(results.map((r) => r.json.checkoutUrl)).size, 1);
    assert.equal(creates().length, 1);
    assert.equal((await payments(f)).length, 1);
  });

  it("X8: the webhook needs the token and settles once", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    fakeXendit.complete(id);

    assert.equal((await webhook(id, {})).status, 401);
    assert.equal((await webhook(id, { "x-callback-token": "wrong-token-xx" })).status, 401);
    assert.equal((await webhook(id, { "x-callback-token": "short" })).status, 401);
    process.env.XENDIT_WEBHOOK_TOKEN = "";
    try {
      assert.equal((await webhook(id, { "x-callback-token": "" })).status, 401);
    } finally {
      process.env.XENDIT_WEBHOOK_TOKEN = WEBHOOK_TOKEN;
    }
    assert.equal(await fineStatus(f), "Unpaid");
    assert.equal((await payments(f))[0].payment_status, "Pending");
    assert.equal(await noticeCount(f), 0);

    const ok = await webhook(id);
    assert.equal(ok.status, 200, ok.text);
    const row = (await payments(f))[0];
    assert.equal(row.payment_status, "Completed");
    assert.ok(row.paid_at);
    assert.equal(await fineStatus(f), "Paid");
    assert.equal(await noticeCount(f), 1);

    for (let i = 0; i < 3; i += 1) assert.equal((await webhook(id)).status, 200);
    assert.equal(await noticeCount(f), 1);
    assert.equal((await payments(f)).length, 1);
    assert.equal((await payments(f))[0].payment_status, "Completed");
    assert.equal((await webhook("ps-unknownsession")).json.ignored, true);
    assert.equal((await webhook("../x")).status, 400);
  });

  it("X9: a forged webhook cannot settle a session Xendit still shows as open", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    const res = await webhook(id);
    assert.equal(res.status, 200);
    assert.equal(await fineStatus(f), "Unpaid");
    assert.equal((await payments(f))[0].payment_status, "Pending");
  });

  it("X10: an expired session fails the payment and the student can try again", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    fakeXendit.expire(id);
    assert.equal((await webhook(id)).status, 200);
    assert.equal((await payments(f))[0].payment_status, "Failed");
    assert.equal(await fineStatus(f), "Unpaid");
    assert.equal((await payOnline(f)).status, 200);
    assert.deepEqual((await payments(f)).map((r) => r.payment_status), ["Failed", "Pending"]);
  });

  it("X11: an amount mismatch is not settled", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    fakeXendit.complete(id, { amount: 50 });
    const errors = mock.method(console, "error", () => {});
    try {
      assert.equal((await webhook(id)).status, 200);
    } finally {
      errors.mock.restore();
    }
    const row = (await payments(f))[0];
    assert.equal(row.payment_status, "Pending");
    assert.match(row.remarks, /Amount mismatch: Xendit reported ₱50\.00, expected ₱113\.00/);
    assert.equal(await fineStatus(f), "Unpaid");
  });

  it("X12: opening the fines page confirms a payment without a webhook", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    fakeXendit.failNext("getSession", fakeXendit.xenditError(0, "NETWORK"));
    const errors = mock.method(console, "error", () => {});
    try {
      const down = await request("GET", "/api/me/penalties", { token: f.token });
      assert.equal(down.status, 200, down.text);
    } finally {
      errors.mock.restore();
    }
    fakeXendit.complete(id);
    const res = await request("GET", "/api/me/penalties", { token: f.token });
    assert.equal(res.status, 200);
    const fine = res.json.fines.find((x) => x.penaltyId === String(f.penalty.penalty_id));
    assert.equal(fine.status, "Paid");
    assert.equal(fine.paymentMethod, "Online");
    assert.equal(res.json.totalBalance, 0);
    assert.equal(await noticeCount(f), 1);
  });

  it("X13: staff cash closes the online checkout first and never double-settles", async () => {
    const lib = (f, receipt) => request("POST", `/api/fines/${f.penalty.penalty_id}/payments`, { token: librarianToken, body: { amount: 100, receiptNo: receipt } });

    const a = await makeFine(100);
    await payOnline(a);
    const [idA] = [...fakeXendit.sessions.keys()];
    const cash = await lib(a, `OP-A-${stamp}`);
    assert.equal(cash.status, 201, cash.text);
    assert.equal(fakeXendit.sessions.get(idA).status, "CANCELED");
    assert.deepEqual((await payments(a)).map((r) => [r.payment_method, r.payment_status]), [["Online", "Failed"], ["Cash", "Completed"]]);
    assert.equal(await fineStatus(a), "Paid");

    const b = await makeFine(100);
    await payOnline(b);
    const idB = [...fakeXendit.sessions.keys()].at(-1);
    fakeXendit.complete(idB);
    const raced = await lib(b, `OP-B-${stamp}`);
    assert.equal(raced.status, 409, raced.text);
    assert.match(raced.json.error, /just paid online/);
    assert.equal(await fineStatus(b), "Paid");
    assert.deepEqual((await payments(b)).map((r) => [r.payment_method, r.payment_status]), [["Online", "Completed"]]);

    const c = await makeFine(100);
    await payOnline(c);
    fakeXendit.failNext("cancelSession", fakeXendit.xenditError(0, "NETWORK"));
    const down = await lib(c, `OP-C-${stamp}`);
    assert.equal(down.status, 503, down.text);
    assert.equal(await fineStatus(c), "Unpaid");
    assert.deepEqual((await payments(c)).map((r) => [r.payment_method, r.payment_status]), [["Online", "Pending"]]);
  });

  it("X22: a checkout opened after staff closed the old one blocks the cash/waive (no double payment)", async () => {
    // Simulate the race: stopOnlinePayment's lookup (no transaction) sees nothing, but a Pending
    // online row exists by the time the cash/waive transaction locks the fine.
    const realFindOne = Payment.findOne;
    const hide = mock.method(Payment, "findOne", function (opts) {
      if (opts?.where?.payment_method === "Online" && opts?.where?.payment_status === "Pending" && !opts.transaction) return Promise.resolve(null);
      return realFindOne.call(this, opts);
    });
    try {
      for (const action of ["cash", "waive"]) {
        const f = await makeFine(100);
        assert.equal((await payOnline(f)).status, 200);
        const res = action === "cash"
          ? await request("POST", `/api/fines/${f.penalty.penalty_id}/payments`, { token: librarianToken, body: { amount: 100, receiptNo: `OP-X22-${stamp}` } })
          : await request("POST", `/api/fines/${f.penalty.penalty_id}/waive`, { token: adminToken, body: { reason: "Race test" } });
        assert.equal(res.status, 409, res.text);
        assert.match(res.json.error, /just started an online payment/);
        assert.equal(await fineStatus(f), "Unpaid");
        assert.deepEqual((await payments(f)).map((r) => [r.payment_method, r.payment_status]), [["Online", "Pending"]]);
      }
    } finally {
      hide.mock.restore();
    }
  });

  it("X23: a session Xendit no longer knows never locks the student out", async () => {
    const f = await makeFine(100);
    assert.equal((await payOnline(f)).status, 200);
    const oldId = [...fakeXendit.sessions.keys()].at(-1);
    fakeXendit.sessions.delete(oldId); // e.g. test keys replaced by live keys
    const again = await payOnline(f);
    assert.equal(again.status, 200, again.text);
    assert.deepEqual((await payments(f)).map((r) => r.payment_status), ["Failed", "Pending"]);

    const g = await makeFine(100);
    await payOnline(g);
    fakeXendit.sessions.delete([...fakeXendit.sessions.keys()].at(-1));
    const page = await request("GET", "/api/me/penalties", { token: g.token });
    assert.equal(page.status, 200);
    assert.deepEqual((await payments(g)).map((r) => r.payment_status), ["Failed"]);
  });

  it("X24: return links carry the fine id, and only https links are sent to Xendit", async () => {
    const prev = process.env.APP_PUBLIC_URL;
    try {
      process.env.APP_PUBLIC_URL = "https://localhost:5173/";
      const f = await makeFine(100);
      await payOnline(f);
      const body = creates().at(-1).args[0];
      assert.equal(body.success_return_url, `https://localhost:5173/app/penalties?payment=done&fine=${f.penalty.penalty_id}`);
      assert.equal(body.cancel_return_url, `https://localhost:5173/app/penalties?payment=cancelled&fine=${f.penalty.penalty_id}`);

      process.env.APP_PUBLIC_URL = "http://localhost:5173"; // Xendit answers 400 INVALID_URL for http
      const g = await makeFine(100);
      await payOnline(g);
      const plain = creates().at(-1).args[0];
      assert.equal(plain.success_return_url, undefined);
      assert.equal(plain.cancel_return_url, undefined);
    } finally {
      if (prev === undefined) delete process.env.APP_PUBLIC_URL; else process.env.APP_PUBLIC_URL = prev;
    }
  });

  it("X25: a fine paid online tells the student what was paid and when", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    fakeXendit.complete([...fakeXendit.sessions.keys()].at(-1));
    const res = await request("GET", "/api/me/penalties", { token: f.token });
    const fine = res.json.fines.find((x) => String(x.id) === String(f.penalty.penalty_id));
    assert.equal(fine.status, "Paid");
    assert.equal(fine.paymentMethod, "Online");
    assert.equal(fine.paidAmount, 100);
    assert.equal(fine.paidFee, 13);
    assert.match(fine.receiptNo, new RegExp(`^PF${f.penalty.penalty_id}T\\d+$`));
    assert.ok(!Number.isNaN(Date.parse(fine.paidAt)), fine.paidAt);
  });

  it("X14: waiving closes the online checkout; a payment that just completed wins", async () => {
    const waive = (f) => request("POST", `/api/fines/${f.penalty.penalty_id}/waive`, { token: adminToken, body: { reason: "Hardship" } });
    const a = await makeFine(100);
    await payOnline(a);
    const [idA] = [...fakeXendit.sessions.keys()];
    assert.equal((await waive(a)).status, 200);
    assert.equal(fakeXendit.sessions.get(idA).status, "CANCELED");
    assert.equal((await payments(a))[0].payment_status, "Failed");
    assert.equal(await fineStatus(a), "Waived");

    const b = await makeFine(100);
    await payOnline(b);
    fakeXendit.complete([...fakeXendit.sessions.keys()].at(-1));
    assert.equal((await waive(b)).status, 409);
    assert.equal(await fineStatus(b), "Paid");
  });

  it("X15: paying online lifts the borrowing block", async () => {
    const f = await makeFine(100);
    const blocked = async () => (await checkBorrowEligibility(f.user.user_id)).reasons.some((r) => r.code === "ACTIVE_PENALTY");
    assert.equal(await blocked(), true);
    await payOnline(f);
    fakeXendit.complete([...fakeXendit.sessions.keys()][0]);
    await request("GET", "/api/me/penalties", { token: f.token });
    assert.equal(await blocked(), false);
  });

  it("X16: voiding an online payment reopens the fine and points to the Xendit dashboard", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    fakeXendit.complete(id);
    await webhook(id);
    const row = (await payments(f))[0];
    const res = await request("POST", `/api/fines/payments/${row.payment_id}/void`, { token: adminToken, body: { reason: "Chargeback" } });
    assert.equal(res.status, 200, res.text);
    assert.match(res.json.message, /Xendit dashboard/);
    assert.equal(await fineStatus(f), "Unpaid");
  });

  it("X17: the staff payment list shows the online payment and its fee", async () => {
    const f = await makeFine(100);
    await payOnline(f);
    const [id] = [...fakeXendit.sessions.keys()];
    fakeXendit.complete(id);
    await webhook(id);
    const row = (await payments(f))[0];
    const res = await request("GET", `/api/fines/payments?search=${row.receipt_no}`, { token: librarianToken });
    const listed = res.json.payments.find((p) => p.paymentId === String(row.payment_id));
    assert.equal(listed.paymentMethod, "Online");
    assert.equal(listed.feeAmount, 13);
    assert.equal(listed.amount, 100);
  });

  it("X18: the database allows one open checkout per fine and one payment per Xendit session", async () => {
    const a = await makeFine(100);
    const b = await makeFine(100);
    const mk = (f, ref) => Payment.create({ penalty_id: f.penalty.penalty_id, amount: 100, payment_method: "Online", payment_status: "Pending", transaction_reference: ref });
    await mk(a, `ps-dup-${stamp}`);
    await assert.rejects(mk(a, `ps-other-${stamp}`), (e) => e.name === "SequelizeUniqueConstraintError");
    await assert.rejects(mk(b, `ps-dup-${stamp}`), (e) => e.name === "SequelizeUniqueConstraintError");
  });

  it("X19: the student's fines carry the online fields", async () => {
    const f = await makeFine(100);
    let res = await request("GET", "/api/me/penalties", { token: f.token });
    assert.equal(res.json.onlinePayment.enabled, true);
    assert.equal(res.json.onlinePayment.feePercent, EDITABLE_SETTINGS.ONLINE_FEE_PERCENT.get());
    const fine = res.json.fines[0];
    // The client rejects the whole list when any of these is empty (bug found in the browser, 2026-12-08).
    assert.equal(fine.student.id, String(f.user.user_id));
    assert.equal(fine.student.firstName, "Juan");
    assert.ok(fine.student.lastName && fine.student.studentNumber, JSON.stringify(fine.student));
    assert.equal(fine.onlineFee, 13);
    assert.equal(fine.onlineTotal, 113);
    assert.equal(fine.onlinePending, false);
    assert.equal(fine.paymentMethod, null);
    assert.match(res.json.message, /Pay online/);

    await payOnline(f);
    res = await request("GET", "/api/me/penalties", { token: f.token });
    assert.equal(res.json.fines[0].onlinePending, true);

    const key = process.env.XENDIT_SECRET_KEY;
    process.env.XENDIT_SECRET_KEY = "";
    setXenditClient(null);
    try {
      res = await request("GET", "/api/me/penalties", { token: f.token });
      assert.equal(res.status, 200);
      assert.equal(res.json.onlinePayment.enabled, false);
      assert.match(res.json.message, /cash/i);
    } finally {
      setXenditClient(fakeXendit);
      process.env.XENDIT_SECRET_KEY = key ?? "";
    }
  });

  describe("client wrapper", () => {
    const realFetch = globalThis.fetch;
    const key = process.env.XENDIT_SECRET_KEY;
    beforeEach(() => {
      setXenditClient(null);
      process.env.XENDIT_SECRET_KEY = "x";
    });
    after(() => {
      globalThis.fetch = realFetch;
      process.env.XENDIT_SECRET_KEY = key ?? "";
      setXenditClient(fakeXendit);
    });

    it("X20: bad session ids are rejected before any request", async () => {
      const spy = mock.fn(async () => { throw new Error("must not be called"); });
      globalThis.fetch = spy;
      for (const id of ["../x", "ps-a/b", "", "ps-", undefined]) {
        await assert.rejects(getSession(id), (e) => e.xendit && e.status === 400);
        await assert.rejects(cancelSession(id), (e) => e.xendit);
      }
      assert.equal(spy.mock.callCount(), 0);
    });

    it("X21: sends Basic auth and JSON, and maps Xendit errors", async () => {
      const calls = [];
      globalThis.fetch = async (url, opts) => {
        calls.push({ url, opts });
        return new Response(JSON.stringify({ error_code: "INVALID_SESSION_STATUS", message: "Not active" }), { status: 422, headers: { "content-type": "application/json" } });
      };
      await assert.rejects(createSession({ amount: 1 }), (e) => e.status === 422 && e.code === "INVALID_SESSION_STATUS" && e.message === "Not active" && e.xendit === true);
      assert.equal(calls[0].url, "https://api.xendit.co/sessions");
      assert.equal(calls[0].opts.method, "POST");
      assert.equal(calls[0].opts.headers.authorization, `Basic ${Buffer.from("x:").toString("base64")}`);
      assert.equal(calls[0].opts.headers["content-type"], "application/json");
      assert.equal(calls[0].opts.body, JSON.stringify({ amount: 1 }));

      globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
      await assert.rejects(getSession("ps-abc"), (e) => e.status === 0 && e.code === "NETWORK");
    });
  });
});
