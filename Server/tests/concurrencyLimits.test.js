// Server/tests/concurrencyLimits.test.js
// Per-student limits under concurrency, one count per held item, renewal and payment row locks,
// and the unique payment receipt index.
import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import { Op } from "sequelize";
import {
  Author,
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Category,
  Notification,
  Payment,
  Penalty,
  Renewal,
  Reservation,
  Student,
  StudentVerification,
  User,
  sequelize,
} from "../models/index.js";
import { createBorrowRequest, reviewBorrowRequest } from "../services/borrowRequestService.js";
import { createReservation } from "../services/reservationService.js";
import { createRenewal } from "../services/renewalService.js";
import { recordCashPayment, waivePenalty } from "../services/penaltyPaymentService.js";
import { countHeldItems } from "../services/borrowEligibilityService.js";
import { getStudentDashboardData } from "../services/studentDashboardService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { updateBookDetails } from "../services/bookService.js";
import { getAdminDashboardData } from "../services/adminDashboardService.js";
import { MAX_ACTIVE_BORROWS } from "../config/libraryRules.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";

const stamp = Date.now();
const day = (offset) => addDays(todayInLibraryTz(), offset);
const PARALLEL = 4;

describe("Concurrency and limit counting", () => {
  let activeTerm;
  let staff;
  let category;
  let author;
  const users = [];
  const books = [];
  let seq = 0;

  async function makeStudent() {
    seq += 1;
    const user = await User.create({
      email: `locks_${stamp}_${seq}@wmsu.edu.ph`,
      password_hash: "hash",
      role: "Student",
      status: "Active",
      first_name: "Lock",
      last_name: `Student ${seq}`,
      email_verified: true,
    });
    users.push(user);
    // student_verifications.user_id references students(user_id)
    await Student.create({
      user_id: user.user_id,
      student_number: `LK-${String(stamp).slice(-6)}-${seq}`,
      college: "CCS",
      course: "BSCS",
      year_level: 3,
    });
    await StudentVerification.create({
      user_id: user.user_id,
      term_id: activeTerm.term_id,
      proof_file: "cor.pdf",
      status: "Approved",
      reviewed_by: staff.user_id,
      reviewed_at: new Date(),
      valid_from: day(-1),
      valid_until: activeTerm.end_date,
    });
    return user;
  }

  async function makeBook({ copies = 1 } = {}) {
    seq += 1;
    const book = await Book.create({
      title: `Lock Book ${stamp}-${seq}`,
      isbn: `LK-${stamp}-${seq}`,
      category_id: category.category_id,
      author_id: author.author_id,
      status: "Active",
    });
    books.push(book);
    for (let i = 0; i < copies; i += 1) {
      await BookCopy.create({
        book_id: book.book_id,
        accession_no: `LK-${stamp}-${seq}-${i}`,
        status: "Available",
        condition_status: "Good",
      });
    }
    return book;
  }

  // `count` Pending requests on titles with no copies (each one held item).
  async function addPendingRequests(user, count) {
    for (let i = 0; i < count; i += 1) {
      const book = await makeBook({ copies: 0 });
      await BorrowRequest.create({ user_id: user.user_id, book_id: book.book_id, status: "Pending", requested_days: 7 });
    }
  }

  // A pending pickup: Approved request + Reserved loan on a Reserved copy, optionally offered
  // from the queue (Ready reservation, linked by reservation_id unless `linked` is false).
  async function makePickup(user, { fromQueue = false, linked = true } = {}) {
    const book = await makeBook({ copies: 0 });
    const copy = await BookCopy.create({
      book_id: book.book_id,
      accession_no: `LK-${stamp}-${book.book_id}-held`,
      status: "Reserved",
      condition_status: "Good",
    });
    const reservation = fromQueue
      ? await Reservation.create({ user_id: user.user_id, book_id: book.book_id, status: "Ready", reservation_date: new Date() })
      : null;
    const request = await BorrowRequest.create({
      user_id: user.user_id,
      book_id: book.book_id,
      status: "Approved",
      requested_days: 7,
      pickup_deadline: new Date(Date.now() + 3 * 86400000),
      reservation_id: linked ? reservation?.reservation_id ?? null : null,
    });
    await BorrowedBook.create({ request_id: request.request_id, book_id: book.book_id, copy_id: copy.copy_id, status: "Reserved" });
    return book;
  }

  async function makeLoan(user, dueDate) {
    const book = await makeBook({ copies: 0 });
    const copy = await BookCopy.create({
      book_id: book.book_id,
      accession_no: `LK-${stamp}-${book.book_id}-loan`,
      status: "Borrowed",
      condition_status: "Good",
    });
    const request = await BorrowRequest.create({ user_id: user.user_id, book_id: book.book_id, status: "Fulfilled", requested_days: 7 });
    return BorrowedBook.create({
      request_id: request.request_id,
      book_id: book.book_id,
      copy_id: copy.copy_id,
      borrow_date: day(-5),
      due_date: dueDate,
      status: "Borrowed",
      issued_by: staff.user_id,
    });
  }

  function outcomes(results) {
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected").map((r) => r.reason);
    return { ok, failed };
  }

  before(async () => {
    activeTerm = await getOrCreateTermForDate(new Date());
    staff = await User.create({
      email: `locks_staff_${stamp}@wmsu.edu.ph`,
      password_hash: "hash",
      role: "Librarian",
      status: "Active",
      first_name: "Lock",
      last_name: "Librarian",
      email_verified: true,
    });
    category = await Category.create({ category_name: `Locks ${stamp}` });
    author = await Author.create({ first_name: "Lock", last_name: `Author ${stamp}` });
  });

  after(async () => {
    const userIds = [...users.map((u) => u.user_id), staff.user_id];
    const bookIds = books.map((b) => b.book_id);
    const loans = await BorrowedBook.findAll({ where: { book_id: { [Op.in]: bookIds } }, attributes: ["borrow_id"] });
    const borrowIds = loans.map((l) => l.borrow_id);
    const penalties = await Penalty.findAll({ where: { borrow_id: { [Op.in]: borrowIds } }, attributes: ["penalty_id"] });
    await Payment.destroy({ where: { penalty_id: { [Op.in]: penalties.map((p) => p.penalty_id) } } });
    await Penalty.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await Renewal.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Reservation.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  describe("Per-student limit under parallel requests", () => {
    it(`${PARALLEL} parallel borrow requests one below the limit: exactly one succeeds`, async () => {
      const student = await makeStudent();
      await addPendingRequests(student, MAX_ACTIVE_BORROWS - 1);
      const targets = [];
      for (let i = 0; i < PARALLEL; i += 1) targets.push(await makeBook({ copies: 1 }));

      const { ok, failed } = outcomes(
        await Promise.allSettled(targets.map((b) => createBorrowRequest(student.user_id, b.book_id))),
      );
      assert.equal(ok.length, 1);
      for (const err of failed) assert.equal(err.code, "MAX_ACTIVE_BORROWS_EXCEEDED", err.message);
      assert.equal((await countHeldItems(student.user_id)).total, MAX_ACTIVE_BORROWS);
    });

    it(`${PARALLEL} parallel reservations one below the limit: exactly one succeeds`, async () => {
      const student = await makeStudent();
      await addPendingRequests(student, MAX_ACTIVE_BORROWS - 1);
      const targets = [];
      for (let i = 0; i < PARALLEL; i += 1) targets.push(await makeBook({ copies: 0 }));

      const { ok, failed } = outcomes(
        await Promise.allSettled(targets.map((b) => createReservation({ userId: student.user_id, bookId: b.book_id }))),
      );
      assert.equal(ok.length, 1);
      for (const err of failed) assert.equal(err.code, "MAX_ACTIVE_BORROWS_EXCEEDED", err.message);
      assert.equal(await Reservation.count({ where: { user_id: student.user_id } }), 1);
    });

    it(`${PARALLEL} parallel reservations for one title: exactly one joins the queue`, async () => {
      const student = await makeStudent();
      const book = await makeBook({ copies: 0 });
      const { ok, failed } = outcomes(
        await Promise.allSettled(
          Array.from({ length: PARALLEL }, () => createReservation({ userId: student.user_id, bookId: book.book_id })),
        ),
      );
      assert.equal(ok.length, 1);
      for (const err of failed) assert.equal(err.code, "DUPLICATE_RESERVATION", err.message);
    });
  });

  describe("Each held item counts once", () => {
    it("a pending pickup (Approved request + Reserved loan) counts once", async () => {
      const student = await makeStudent();
      const book = await makePickup(student);
      assert.deepEqual(await countHeldItems(student.user_id, { bookId: book.book_id }), { total: 1, forBook: 1 });
    });

    it("a Ready reservation counts once with its linked Approved request, and with a legacy unlinked one", async () => {
      const linked = await makeStudent();
      const linkedBook = await makePickup(linked, { fromQueue: true });
      assert.deepEqual(await countHeldItems(linked.user_id, { bookId: linkedBook.book_id }), { total: 1, forBook: 1 });

      const legacy = await makeStudent();
      await makePickup(legacy, { fromQueue: true, linked: false });
      assert.equal((await countHeldItems(legacy.user_id)).total, 1);
    });

    it("a Waiting reservation and a picked-up loan each count once", async () => {
      const student = await makeStudent();
      await makeLoan(student, day(5));
      await Reservation.create({ user_id: student.user_id, book_id: (await makeBook({ copies: 0 })).book_id, status: "Waiting", reservation_date: new Date() });
      assert.equal((await countHeldItems(student.user_id)).total, 2);
    });

    it("borrow request: an offered reservation pickup does not use two slots", async () => {
      const student = await makeStudent();
      await makePickup(student, { fromQueue: true });
      await addPendingRequests(student, MAX_ACTIVE_BORROWS - 2);
      await createBorrowRequest(student.user_id, (await makeBook()).book_id);
      await assert.rejects(createBorrowRequest(student.user_id, (await makeBook()).book_id), { code: "MAX_ACTIVE_BORROWS_EXCEEDED" });
    });

    it("reservation: an offered reservation pickup does not use two slots", async () => {
      const student = await makeStudent();
      await makePickup(student, { fromQueue: true });
      await addPendingRequests(student, MAX_ACTIVE_BORROWS - 2);
      const res = await createReservation({ userId: student.user_id, bookId: (await makeBook({ copies: 0 })).book_id });
      assert.equal(res.status, "Waiting");
    });

    it("review: approving the last free slot works with an offered reservation pickup held", async () => {
      const student = await makeStudent();
      await makePickup(student, { fromQueue: true });
      await addPendingRequests(student, MAX_ACTIVE_BORROWS - 2);
      const book = await makeBook({ copies: 1 });
      const pending = await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, status: "Pending", requested_days: 7 });
      const result = await reviewBorrowRequest({ requestId: pending.request_id, reviewerId: staff.user_id, decision: "approve" });
      assert.equal(result.status, "Approved");
    });

    it("dashboard commitments count an offered reservation pickup once", async () => {
      const student = await makeStudent();
      await makePickup(student, { fromQueue: true });
      const data = await getStudentDashboardData(student.user_id);
      assert.equal(data.commitments.active, 1);
    });
  });

  describe("Status names match the CHECK constraints", () => {
    it("archiving a title is refused while it has a Ready reservation", async () => {
      const student = await makeStudent();
      const book = await makeBook({ copies: 0 });
      await Reservation.create({ user_id: student.user_id, book_id: book.book_id, status: "Ready", reservation_date: new Date() });
      await assert.rejects(updateBookDetails(book.book_id, { isArchived: true }, staff.user_id), { code: "INVALID_STATE" });
    });

    it("admin copiesByStatus lists the copy statuses the database allows", async () => {
      const { copiesByStatus } = await getAdminDashboardData(staff.user_id);
      for (const key of ["AVAILABLE", "BORROWED", "RESERVED", "MAINTENANCE", "LOST", "WITHDRAWN"]) assert.ok(key in copiesByStatus, key);
      for (const key of ["DAMAGED", "IN_REPAIR"]) assert.ok(!(key in copiesByStatus), key);
    });
  });

  describe("Renewal row lock", () => {
    it("two parallel renewals of one loan: exactly one is approved", async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(2));
      const { ok, failed } = outcomes(
        await Promise.allSettled([1, 2].map(() => createRenewal({ loanId: loan.borrow_id, userId: student.user_id, requestedDurationDays: 7 }))),
      );
      assert.equal(ok.length, 1);
      assert.equal(failed[0].code, "RENEWAL_LIMIT_REACHED", failed[0].message);
      assert.equal(await Renewal.count({ where: { borrow_id: loan.borrow_id, renewal_status: "Approved" } }), 1);
      assert.equal(String((await BorrowedBook.findByPk(loan.borrow_id)).due_date).slice(0, 10), day(9));
    });
  });

  describe("Payment row lock and unique receipt", () => {
    async function makePenalty(amount = 50) {
      const loan = await makeLoan(await makeStudent(), day(5));
      return Penalty.create({ borrow_id: loan.borrow_id, penalty_type: "Damaged Book", amount, status: "Unpaid", reason: "test", created_by: staff.user_id });
    }

    it("two parallel payments on one penalty: one succeeds, the other gets 409", async () => {
      const penalty = await makePenalty();
      const { ok, failed } = outcomes(
        await Promise.allSettled(
          ["A", "B"].map((s) => recordCashPayment(penalty.penalty_id, { amount: 50, receiptNo: `LK-${stamp}-${s}` }, staff.user_id)),
        ),
      );
      assert.equal(ok.length, 1);
      assert.equal(failed[0].status, 409, failed[0].message);
      assert.equal(await Payment.count({ where: { penalty_id: penalty.penalty_id } }), 1);
      assert.equal((await Penalty.findByPk(penalty.penalty_id)).status, "Paid");
    });

    it("two parallel payments with the same receipt number: one succeeds, the other gets 409", async () => {
      const [p1, p2] = [await makePenalty(), await makePenalty()];
      const receiptNo = `LK-${stamp}-SAME`;
      const { ok, failed } = outcomes(
        await Promise.allSettled([p1, p2].map((p) => recordCashPayment(p.penalty_id, { amount: 50, receiptNo }, staff.user_id))),
      );
      assert.equal(ok.length, 1);
      assert.equal(failed[0].status, 409, failed[0].message);
      assert.equal(await Payment.count({ where: { receipt_no: receiptNo } }), 1);
    });

    it("a receipt number that differs only by surrounding spaces is a duplicate (409)", async () => {
      const [p1, p2] = [await makePenalty(), await makePenalty()];
      const receiptNo = `LK-${stamp}-TRIM`;
      await recordCashPayment(p1.penalty_id, { amount: 50, receiptNo }, staff.user_id);
      await assert.rejects(recordCashPayment(p2.penalty_id, { amount: 50, receiptNo: ` ${receiptNo} ` }, staff.user_id), { status: 409 });
    });

    for (const order of ["waive first", "payment first"]) {
      it(`a payment and a waiver racing on one penalty (${order}): exactly one settles it, the other gets 409`, async () => {
        const penalty = await makePenalty();
        const pay = () => recordCashPayment(penalty.penalty_id, { amount: 50, receiptNo: `LK-${stamp}-W-${penalty.penalty_id}` }, staff.user_id);
        const waive = () => waivePenalty(penalty.penalty_id, { reason: "race test" }, staff.user_id);
        const calls = order === "waive first" ? [waive(), pay()] : [pay(), waive()];
        const { ok, failed } = outcomes(await Promise.allSettled(calls));
        assert.equal(ok.length, 1);
        assert.equal(failed[0].status, 409, failed[0].message);
        const { status } = await Penalty.findByPk(penalty.penalty_id);
        const paid = await Payment.count({ where: { penalty_id: penalty.penalty_id } });
        assert.ok((status === "Paid" && paid === 1) || (status === "Waived" && paid === 0), `${status} with ${paid} payment(s)`);
      });
    }

    it("two parallel waivers of one penalty: one succeeds, the other gets 409", async () => {
      const penalty = await makePenalty();
      const { ok, failed } = outcomes(
        await Promise.allSettled([1, 2].map(() => waivePenalty(penalty.penalty_id, { reason: "race test" }, staff.user_id))),
      );
      assert.equal(ok.length, 1);
      assert.equal(failed[0].status, 409, failed[0].message);
    });
  });
});
