// Server/tests/circulationJobs.test.js
// Daily circulation job (due-soon / overdue notices), queue dispatch after every copy release,
// and notifications that can never roll back the business change.
import assert from "node:assert/strict";
import { describe, it, before, after, mock } from "node:test";
import { Op } from "sequelize";
import {
  Author,
  Book,
  BookCopy,
  BorrowedBook,
  BorrowRequest,
  Category,
  Notification,
  Reservation,
  ReturnedBook,
  Student,
  StudentVerification,
  User,
  sequelize,
} from "../models/index.js";
import { createBorrowRequest, expireStalePickups } from "../services/borrowFlowService.js";
import { returnBorrowedBook } from "../services/returnService.js";
import { sendLoanNotices } from "../services/loanNoticeService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { MAX_ACTIVE_BORROWS } from "../config/libraryRules.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";

const stamp = Date.now();
const day = (offset) => addDays(todayInLibraryTz(), offset);

describe("Circulation jobs", () => {
  let activeTerm;
  let staff;
  let category;
  let author;
  const users = [];
  const books = [];
  let seq = 0;

  async function makeStudent({ cor = true } = {}) {
    seq += 1;
    const user = await User.create({
      email: `circ_${stamp}_${seq}@wmsu.edu.ph`,
      password_hash: "hash",
      role: "Student",
      status: "Active",
      first_name: "Circ",
      last_name: `Student ${seq}`,
      email_verified: true,
    });
    users.push(user);
    // student_verifications.user_id references students(user_id), as in the real database
    await Student.create({
      user_id: user.user_id,
      student_number: `CJ-${String(stamp).slice(-6)}-${seq}`,
      college: "CCS",
      course: "BSCS",
      year_level: 3,
    });
    if (cor) {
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
    }
    return user;
  }

  async function makeBook(copies = 0) {
    seq += 1;
    const book = await Book.create({
      title: `Circulation Book ${stamp}-${seq}`,
      isbn: `CJ-${stamp}-${seq}`,
      category_id: category.category_id,
      author_id: author.author_id,
      status: "Active",
    });
    books.push(book);
    for (let i = 0; i < copies; i += 1) {
      await BookCopy.create({ book_id: book.book_id, accession_no: `CJ-${stamp}-${seq}-${i}`, status: "Available", condition_status: "Good" });
    }
    return book;
  }

  // A picked-up loan on a fresh copy of `book`, due on `dueDate`.
  async function makeLoan(user, dueDate, book = null) {
    const loanBook = book || (await makeBook());
    const copy = await BookCopy.create({
      book_id: loanBook.book_id,
      accession_no: `CJ-${stamp}-${loanBook.book_id}-loan-${user.user_id}`,
      status: "Borrowed",
      condition_status: "Good",
    });
    const request = await BorrowRequest.create({ user_id: user.user_id, book_id: loanBook.book_id, status: "Fulfilled", requested_days: 7 });
    return BorrowedBook.create({
      request_id: request.request_id,
      book_id: loanBook.book_id,
      copy_id: copy.copy_id,
      borrow_date: day(-7),
      due_date: dueDate,
      status: "Borrowed",
      issued_by: staff.user_id,
    });
  }

  const waitFor = (user, book, requestedDays = null) =>
    Reservation.create({ user_id: user.user_id, book_id: book.book_id, status: "Waiting", requested_days: requestedDays });

  const notices = (type, borrowId) => Notification.count({ where: { type, related_entity_type: "LOAN", related_entity_id: borrowId } });

  before(async () => {
    activeTerm = await getOrCreateTermForDate(new Date());
    staff = await User.create({
      email: `circ_staff_${stamp}@wmsu.edu.ph`,
      password_hash: "hash",
      role: "Librarian",
      status: "Active",
      first_name: "Circ",
      last_name: "Librarian",
      email_verified: true,
    });
    category = await Category.create({ category_name: `Circulation ${stamp}` });
    author = await Author.create({ first_name: "Circ", last_name: `Jobs ${stamp}` });
  });

  after(async () => {
    const userIds = [...users.map((u) => u.user_id), staff.user_id];
    const bookIds = books.map((b) => b.book_id);
    const borrowIds = (await BorrowedBook.findAll({ where: { book_id: { [Op.in]: bookIds } }, attributes: ["borrow_id"] })).map((l) => l.borrow_id);
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await ReturnedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Reservation.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  describe("Due-soon and overdue notices", () => {
    it("sends each notice once per loan, however often the job runs", async () => {
      const student = await makeStudent();
      const dueTomorrow = await makeLoan(student, day(1));
      const overdue = await makeLoan(student, day(-2));
      const notDueYet = await makeLoan(student, day(5));

      await sendLoanNotices();
      await sendLoanNotices();

      assert.equal(await notices("DUE_SOON", dueTomorrow.borrow_id), 1);
      assert.equal(await notices("LOAN_OVERDUE", dueTomorrow.borrow_id), 0);
      assert.equal(await notices("LOAN_OVERDUE", overdue.borrow_id), 1);
      assert.equal(await notices("DUE_SOON", overdue.borrow_id), 0);
      assert.equal(await notices("DUE_SOON", notDueYet.borrow_id) + (await notices("LOAN_OVERDUE", notDueYet.borrow_id)), 0);

      const notice = await Notification.findOne({ where: { type: "DUE_SOON", related_entity_id: dueTomorrow.borrow_id } });
      assert.equal(String(notice.user_id), String(student.user_id));

      // The day it passes its due date, the due-soon loan gets its overdue notice too (still once).
      await sendLoanNotices(new Date(Date.now() + 2 * 86400000));
      await sendLoanNotices(new Date(Date.now() + 2 * 86400000));
      assert.equal(await notices("LOAN_OVERDUE", dueTomorrow.borrow_id), 1);
    });

    it("sends a new due-soon notice after a renewal moves the due date, still once per due date", async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(1));
      await sendLoanNotices();
      assert.equal(await notices("DUE_SOON", loan.borrow_id), 1);

      await loan.update({ due_date: day(8) }); // what an approved renewal does to the loan
      const nearNewDate = new Date(Date.now() + 7 * 86400000);
      await sendLoanNotices(nearNewDate);
      await sendLoanNotices(nearNewDate);
      await sendLoanNotices();

      const sent = await Notification.findAll({
        where: { type: "DUE_SOON", related_entity_type: "LOAN", related_entity_id: loan.borrow_id },
        attributes: ["message"],
        order: [["notification_id", "ASC"]],
      });
      assert.equal(sent.length, 2);
      const newDate = new Date(`${day(8)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" });
      assert.match(sent[1].message, new RegExp(newDate));
      assert.equal(await notices("LOAN_OVERDUE", loan.borrow_id), 0);
    });

    it("skips returned loans", async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(-1));
      await loan.update({ status: "Returned" });
      await sendLoanNotices();
      assert.equal(await notices("LOAN_OVERDUE", loan.borrow_id), 0);
    });
  });

  describe("Queue dispatch on copy release", () => {
    it("a return offers the copy to the next waiting student, with their requested loan days", async () => {
      const borrower = await makeStudent();
      const waiting = await makeStudent();
      const book = await makeBook();
      const loan = await makeLoan(borrower, day(3), book);
      const reservation = await waitFor(waiting, book, 14);

      const result = await returnBorrowedBook({ borrowId: loan.borrow_id, staffId: staff.user_id });

      assert.equal(result.offeredToReservationId, String(reservation.reservation_id));
      await reservation.reload();
      assert.equal(reservation.status, "Ready");
      assert.equal((await BookCopy.findByPk(loan.copy_id)).status, "Reserved");
      const request = await BorrowRequest.findOne({ where: { reservation_id: reservation.reservation_id } });
      assert.equal(request.requested_days, 14);
      assert.ok(await Notification.findOne({ where: { user_id: waiting.user_id, type: "RESERVATION_OFFERED" } }));
    });

    it("a pickup expiry closes the Ready reservation and offers the copy to the next student", async () => {
      const first = await makeStudent();
      const second = await makeStudent();
      const book = await makeBook();
      const loan = await makeLoan(await makeStudent(), day(3), book);
      const firstRes = await waitFor(first, book);
      const secondRes = await waitFor(second, book);

      await returnBorrowedBook({ borrowId: loan.borrow_id, staffId: staff.user_id });
      await firstRes.reload();
      assert.equal(firstRes.status, "Ready");
      const firstRequest = await BorrowRequest.findOne({ where: { reservation_id: firstRes.reservation_id } });
      assert.equal(firstRequest.requested_days, 7); // legacy reservation without requested_days: default loan days

      await firstRequest.update({ pickup_deadline: new Date(Date.now() - 1000) });
      await expireStalePickups();

      await firstRes.reload();
      await secondRes.reload();
      assert.equal(firstRes.status, "Expired");
      assert.equal(secondRes.status, "Ready");
      const secondLoan = await BorrowedBook.findOne({
        where: { status: "Reserved" },
        include: [{ model: BorrowRequest, as: "request", where: { reservation_id: secondRes.reservation_id } }],
      });
      assert.equal(secondLoan.copy_id, loan.copy_id);
    });

    it("skipped students keep their place and the copy goes to the next eligible one", async () => {
      const noCor = await makeStudent({ cor: false });
      const eligible = await makeStudent();
      const book = await makeBook();
      const loan = await makeLoan(await makeStudent(), day(3), book);
      const skippedRes = await waitFor(noCor, book);
      const servedRes = await waitFor(eligible, book);

      await returnBorrowedBook({ borrowId: loan.borrow_id, staffId: staff.user_id });

      await skippedRes.reload();
      await servedRes.reload();
      assert.equal(skippedRes.status, "Waiting");
      assert.equal(servedRes.status, "Ready");
      const skipNotice = await Notification.findOne({ where: { user_id: noCor.user_id, type: "RESERVATION_SKIPPED" } });
      assert.ok(skipNotice);
      assert.match(skipNotice.message, /verification/i);

      // A second release the same day skips them again but does not notify them again.
      const secondLoan = await makeLoan(await makeStudent(), day(3), book);
      await returnBorrowedBook({ borrowId: secondLoan.borrow_id, staffId: staff.user_id });
      await skippedRes.reload();
      assert.equal(skippedRes.status, "Waiting");
      assert.equal((await BookCopy.findByPk(secondLoan.copy_id)).status, "Available");
      assert.equal(await Notification.count({ where: { user_id: noCor.user_id, type: "RESERVATION_SKIPPED" } }), 1);

      // A notice from an earlier day does not block today's.
      await Notification.update(
        { created_at: new Date(Date.now() - 2 * 86400000) },
        { where: { user_id: noCor.user_id, type: "RESERVATION_SKIPPED" }, silent: true },
      );
      const thirdLoan = await makeLoan(await makeStudent(), day(3), book);
      await returnBorrowedBook({ borrowId: thirdLoan.borrow_id, staffId: staff.user_id });
      assert.equal(await Notification.count({ where: { user_id: noCor.user_id, type: "RESERVATION_SKIPPED" } }), 2);
    });
  });

  describe("Queue limits", () => {
    // Pending requests on other titles, so the student holds `count` items besides the reservation.
    async function holdItems(user, count) {
      for (let i = 0; i < count; i += 1) {
        const other = await makeBook();
        await BorrowRequest.create({ user_id: user.user_id, book_id: other.book_id, status: "Pending", requested_days: 7 });
      }
    }

    it("offers the copy to a student exactly at the limit but skips one over it", async () => {
      const over = await makeStudent();
      const atLimit = await makeStudent();
      const book = await makeBook();
      const loan = await makeLoan(await makeStudent(), day(3), book);
      // The Waiting reservation itself counts: MAX-1 other items + it = exactly the limit.
      await holdItems(atLimit, MAX_ACTIVE_BORROWS - 1);
      await holdItems(over, MAX_ACTIVE_BORROWS); // e.g. the admin lowered the limit
      const overRes = await waitFor(over, book);
      const atLimitRes = await waitFor(atLimit, book);

      await returnBorrowedBook({ borrowId: loan.borrow_id, staffId: staff.user_id });

      await overRes.reload();
      await atLimitRes.reload();
      assert.equal(overRes.status, "Waiting", "over-limit student keeps their place");
      assert.equal(atLimitRes.status, "Ready", "student at the limit is served");
      const notice = await Notification.findOne({ where: { user_id: over.user_id, type: "RESERVATION_SKIPPED" } });
      assert.match(notice.message, /Maximum allowed active library borrows/);
    });
  });

  describe("Notifications after commit", () => {
    it("a failing notification does not roll back a return", async (t) => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(3));
      // A real DB error: inside the business transaction it would abort it.
      t.mock.method(Notification, "create", async (values, options) => {
        await sequelize.query("SELECT 1/0", { transaction: options?.transaction });
      });

      const result = await returnBorrowedBook({ borrowId: loan.borrow_id, staffId: staff.user_id });

      assert.equal(result.loan.status, "Returned");
      assert.equal((await BorrowedBook.findByPk(loan.borrow_id)).status, "Returned");
      assert.ok(await ReturnedBook.findOne({ where: { borrow_id: loan.borrow_id } }));
    });

    it("a failing notification inside a transaction does not roll back the request", async (t) => {
      const student = await makeStudent();
      const book = await makeBook(1);
      // A real DB error: inside the business transaction it would abort it.
      t.mock.method(Notification, "create", async (values, options) => {
        await sequelize.query("SELECT 1/0", { transaction: options?.transaction });
      });

      const request = await createBorrowRequest(student.user_id, book.book_id);

      assert.equal((await BorrowRequest.findByPk(request.requestId)).status, "Approved");
      mock.restoreAll();
      assert.equal(await Notification.count({ where: { user_id: student.user_id } }), 0);
    });
  });
});
