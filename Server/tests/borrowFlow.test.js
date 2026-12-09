// Server/tests/borrowFlow.test.js
// Borrowing rules: eligibility (account, suspension, COR for the Active term, unpaid penalties,
// overdue grace), availability, duplicates, limits, cancellation, pickup expiry and renewal.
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
  Penalty,
  Renewal,
  Student,
  StudentVerification,
  Suspension,
  User,
  sequelize,
} from "../models/index.js";
import {
  BorrowRequestError,
  cancelBorrowRequest,
  cancelBorrowRequestAsStaff,
  createBorrowRequest,
  expireStalePickups,
  pickupBook,
  reviewBorrowRequest,
} from "../services/borrowRequestService.js";
import { getBookDetails, listBooks } from "../services/bookService.js";
import { createRenewal } from "../services/renewalService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { MAX_ACTIVE_BORROWS, MAX_COPIES_PER_BOOK, OVERDUE_GRACE_DAYS } from "../config/libraryRules.js";
import { addDays, todayInLibraryTz } from "../utils/libraryDate.js";

const stamp = Date.now();
const day = (offset) => addDays(todayInLibraryTz(), offset);

describe("Borrow Flow Test Suite", () => {
  let activeTerm;
  let staff;
  let category;
  let author;
  const users = [];
  const books = [];
  let seq = 0;

  async function makeStudent({ cor = "Approved", ...fields } = {}) {
    seq += 1;
    const user = await User.create({
      email: `borrowflow_${stamp}_${seq}@wmsu.edu.ph`,
      password_hash: "hash",
      role: "Student",
      status: "Active",
      first_name: "Borrow",
      last_name: `Student ${seq}`,
      email_verified: true,
      ...fields,
    });
    users.push(user);
    // student_verifications.user_id references students(user_id), as in the real database
    await Student.create({
      user_id: user.user_id,
      student_number: `BF-${String(stamp).slice(-6)}-${seq}`,
      college: "CCS",
      course: "BSCS",
      year_level: 3,
    });
    if (cor) {
      await StudentVerification.create({
        user_id: user.user_id,
        term_id: activeTerm.term_id,
        proof_file: "cor.pdf",
        status: cor,
        reviewed_by: cor === "Pending" ? null : staff.user_id,
        reviewed_at: cor === "Pending" ? null : new Date(),
        valid_from: cor === "Pending" ? null : day(-1),
        valid_until: cor === "Pending" ? null : activeTerm.end_date,
      });
    }
    return user;
  }

  async function makeBook({ copies = 1, condition = "Good" } = {}) {
    seq += 1;
    const book = await Book.create({
      title: `Borrow Flow Book ${stamp}-${seq}`,
      isbn: `BF-${stamp}-${seq}`,
      category_id: category.category_id,
      author_id: author.author_id,
      status: "Active",
    });
    books.push(book);
    for (let i = 0; i < copies; i += 1) {
      await BookCopy.create({
        book_id: book.book_id,
        accession_no: `BF-${stamp}-${seq}-${i}`,
        status: "Available",
        condition_status: condition,
      });
    }
    return book;
  }

  // A picked-up loan (request Fulfilled, loan Borrowed) on its own copy, due on `dueDate`.
  async function makeLoan(user, dueDate) {
    const book = await makeBook({ copies: 0 });
    const copy = await BookCopy.create({
      book_id: book.book_id,
      accession_no: `BF-${stamp}-${book.book_id}-loan`,
      status: "Borrowed",
      condition_status: "Good",
    });
    const request = await BorrowRequest.create({ user_id: user.user_id, book_id: book.book_id, status: "Fulfilled", requested_days: 7 });
    return BorrowedBook.create({
      request_id: request.request_id,
      book_id: book.book_id,
      copy_id: copy.copy_id,
      borrow_date: day(-14),
      due_date: dueDate,
      status: "Borrowed",
      issued_by: staff.user_id,
    });
  }

  const rejectsWith = (promise, status, code) =>
    assert.rejects(promise, (err) => {
      assert.ok(err instanceof BorrowRequestError || err.name === "RenewalError", err.message);
      assert.equal(err.status, status);
      assert.equal(err.code, code);
      return true;
    });

  before(async () => {
    activeTerm = await getOrCreateTermForDate(new Date());
    staff = await User.create({
      email: `borrowflow_staff_${stamp}@wmsu.edu.ph`,
      password_hash: "hash",
      role: "Librarian",
      status: "Active",
      first_name: "Borrow",
      last_name: "Librarian",
      email_verified: true,
    });
    category = await Category.create({ category_name: `Borrow Flow ${stamp}` });
    author = await Author.create({ first_name: "Borrow", last_name: `Flow ${stamp}` });
  });

  after(async () => {
    const userIds = [...users.map((u) => u.user_id), staff.user_id];
    const bookIds = books.map((b) => b.book_id);
    const loans = await BorrowedBook.findAll({ where: { book_id: { [Op.in]: bookIds } }, attributes: ["borrow_id"] });
    const borrowIds = loans.map((l) => l.borrow_id);
    await Renewal.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await Penalty.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Suspension.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowRequest.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await BookCopy.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Book.destroy({ where: { book_id: { [Op.in]: bookIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  describe("Suspension date windows", () => {
    const cases = [
      ["blocks an Active suspension that started in the past with no end date", { start_date: day(-30), end_date: null }, false],
      ["blocks an Active suspension that ends in the future", { start_date: day(-3), end_date: day(7) }, false],
      ["allows an Active suspension that starts in the future", { start_date: day(30), end_date: day(40) }, true],
      ["allows an Active suspension that already ended", { start_date: day(-40), end_date: day(-30) }, true],
      ["allows a Lifted suspension", { start_date: day(-30), end_date: null, status: "Lifted", lifted_at: new Date() }, true],
    ];
    for (const [name, window, allowed] of cases) {
      it(name, async () => {
        const student = await makeStudent();
        const book = await makeBook();
        await Suspension.create({
          user_id: student.user_id,
          reason_type: "Violation",
          reason_details: name,
          suspended_by: staff.user_id,
          status: "Active",
          ...window,
          ...(window.status === "Lifted" ? { lifted_by: staff.user_id } : {}),
        });
        const attempt = createBorrowRequest(student.user_id, book.book_id);
        if (allowed) assert.equal((await attempt).status, "Approved");
        else await rejectsWith(attempt, 403, "ACTIVE_SUSPENSION");
      });
    }
  });

  describe("Account, COR, penalty and overdue checks", () => {
    it("blocks a student whose account is not active", async () => {
      const student = await makeStudent({ status: "Inactive" });
      await rejectsWith(createBorrowRequest(student.user_id, (await makeBook()).book_id), 403, "USER_NOT_ACTIVE");
    });

    it("requires a COR for the Active term", async () => {
      const student = await makeStudent({ cor: null });
      await rejectsWith(createBorrowRequest(student.user_id, (await makeBook()).book_id), 403, "VERIFICATION_REQUIRED");
    });

    it("does not accept an Approved COR from another term", async () => {
      const student = await makeStudent({ cor: null });
      const pastTerm = await getOrCreateTermForDate(new Date("2024-09-15"));
      assert.notEqual(pastTerm.status, "Active");
      await StudentVerification.create({
        user_id: student.user_id,
        term_id: pastTerm.term_id,
        proof_file: "old-cor.pdf",
        status: "Approved",
        reviewed_by: staff.user_id,
        reviewed_at: new Date(),
        valid_from: pastTerm.start_date,
        valid_until: pastTerm.end_date,
      });
      await rejectsWith(createBorrowRequest(student.user_id, (await makeBook()).book_id), 403, "VERIFICATION_REQUIRED");
    });

    it("blocks a student whose COR is still pending", async () => {
      const student = await makeStudent({ cor: "Pending" });
      await rejectsWith(createBorrowRequest(student.user_id, (await makeBook()).book_id), 403, "VERIFICATION_PENDING");
    });

    it("blocks a student with an unpaid penalty and allows one whose penalty is paid", async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(5));
      const penalty = await Penalty.create({
        borrow_id: loan.borrow_id,
        penalty_type: "Damaged Book",
        reason: "Water damage",
        amount: 50,
        status: "Unpaid",
        created_by: staff.user_id,
      });
      const book = await makeBook();
      await rejectsWith(createBorrowRequest(student.user_id, book.book_id), 403, "ACTIVE_PENALTY");

      await penalty.update({ status: "Paid" });
      assert.equal((await createBorrowRequest(student.user_id, book.book_id)).status, "Approved");
    });

    it(`blocks a student with a loan more than ${OVERDUE_GRACE_DAYS} days overdue`, async () => {
      const student = await makeStudent();
      await makeLoan(student, day(-(OVERDUE_GRACE_DAYS + 1)));
      await rejectsWith(createBorrowRequest(student.user_id, (await makeBook()).book_id), 403, "OVERDUE_GRACE_EXCEEDED");
    });

    it(`allows a student whose loan is overdue by ${OVERDUE_GRACE_DAYS} days or less, with no late fine`, async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(-OVERDUE_GRACE_DAYS));
      assert.equal((await createBorrowRequest(student.user_id, (await makeBook()).book_id)).status, "Approved");
      assert.equal(await Penalty.count({ where: { borrow_id: loan.borrow_id } }), 0);
    });
  });

  describe("Availability, duplicates and limits", () => {
    it("rejects with 409 when the book has no copies or only damaged ones", async () => {
      const student = await makeStudent();
      const noCopies = await makeBook({ copies: 0 });
      const damagedOnly = await makeBook({ condition: "Damaged" });
      await rejectsWith(createBorrowRequest(student.user_id, noCopies.book_id), 409, "NO_COPY_AVAILABLE");
      await rejectsWith(createBorrowRequest(student.user_id, damagedOnly.book_id), 409, "NO_COPY_AVAILABLE");
    });

    it("book listing and details count only Available, Good copies", async () => {
      const damagedOnly = await makeBook({ condition: "Damaged" });
      const good = await makeBook({ copies: 2 });
      assert.equal((await getBookDetails(damagedOnly.book_id)).availableCopies, 0);
      assert.equal((await getBookDetails(good.book_id)).availableCopies, 2);
      const list = await listBooks({ search: damagedOnly.title, page: 1, limit: 10 });
      assert.equal(list.books.length, 1);
      assert.equal(list.books[0].availableCopies, 0);
    });

    it("auto-approves an eligible request, reserves a copy and notifies the student", async () => {
      const student = await makeStudent();
      const book = await makeBook();
      const request = await createBorrowRequest(student.user_id, book.book_id);
      assert.equal(request.status, "Approved");
      assert.ok(request.pickupDeadline);
      assert.equal((await BookCopy.findByPk(request.assignedCopyId)).status, "Reserved");
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Reserved");
      const notice = await Notification.findOne({
        where: { user_id: student.user_id, type: "BORROW_REQUEST_APPROVED", related_entity_id: request.requestId },
      });
      assert.ok(notice);
    });

    it("re-approving with the same copy keeps the hold (the copy id is a BIGINT string from the DB)", async () => {
      const student = await makeStudent();
      const request = await createBorrowRequest(student.user_id, (await makeBook()).book_id);
      const loanBefore = await BorrowedBook.findByPk(request.borrowId);
      const deadlineBefore = (await BorrowRequest.findByPk(request.requestId)).pickup_deadline.getTime();
      await reviewBorrowRequest({
        requestId: request.requestId,
        reviewerId: staff.user_id,
        decision: "approve",
        copyId: Number(request.assignedCopyId),
      });
      const loanAfter = await BorrowedBook.findByPk(request.borrowId);
      assert.equal(loanAfter.status, "Reserved");
      assert.equal(String(loanAfter.copy_id), String(loanBefore.copy_id));
      assert.equal((await BorrowRequest.findByPk(request.requestId)).pickup_deadline.getTime(), deadlineBefore);
    });

    it("allows a second open request for the same title, but not past the per-title limit", async () => {
      const student = await makeStudent();
      const book = await makeBook({ copies: MAX_COPIES_PER_BOOK + 1 });
      for (let i = 0; i < MAX_COPIES_PER_BOOK; i += 1) await createBorrowRequest(student.user_id, book.book_id);
      await rejectsWith(createBorrowRequest(student.user_id, book.book_id), 409, "MAX_COPIES_PER_BOOK_EXCEEDED");
    });

    it(`blocks a new request once ${MAX_ACTIVE_BORROWS} requests/loans are open`, async () => {
      const student = await makeStudent();
      for (let i = 0; i < MAX_ACTIVE_BORROWS; i += 1) {
        const book = await makeBook({ copies: 0 });
        await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, status: "Pending", requested_days: 7 });
      }
      await rejectsWith(createBorrowRequest(student.user_id, (await makeBook()).book_id), 409, "MAX_ACTIVE_BORROWS_EXCEEDED");
    });
  });

  describe("Cancellation and pickup expiry", () => {
    it("the owner can cancel and the copy is released; another student gets 404", async () => {
      const student = await makeStudent();
      const other = await makeStudent();
      const request = await createBorrowRequest(student.user_id, (await makeBook()).book_id);

      await rejectsWith(cancelBorrowRequest({ requestId: request.requestId, userId: other.user_id }), 404, "REQUEST_NOT_FOUND");

      const cancelled = await cancelBorrowRequest({ requestId: request.requestId, userId: student.user_id });
      assert.equal(cancelled.status, "Cancelled");
      assert.equal((await BookCopy.findByPk(request.assignedCopyId)).status, "Available");
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Cancelled");
    });

    it("staff can cancel an approved request with a reason: copy released and student notified", async () => {
      const student = await makeStudent();
      const request = await createBorrowRequest(student.user_id, (await makeBook()).book_id);

      await rejectsWith(cancelBorrowRequestAsStaff({ requestId: request.requestId, staffId: staff.user_id, reason: "  " }), 422, "REASON_REQUIRED");

      const cancelled = await cancelBorrowRequestAsStaff({ requestId: request.requestId, staffId: staff.user_id, reason: "Copy is damaged" });
      assert.equal(cancelled.status, "Cancelled");
      const row = await BorrowRequest.findByPk(request.requestId);
      assert.equal(row.status, "Cancelled");
      assert.match(row.remarks, /Copy is damaged/);
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Cancelled");
      assert.equal((await BookCopy.findByPk(request.assignedCopyId)).status, "Available");
      const notice = await Notification.findOne({ where: { user_id: student.user_id, type: "BORROW_REQUEST_CANCELLED" } });
      assert.match(notice.message, /Copy is damaged/);

      // Already cancelled: no longer open
      await rejectsWith(cancelBorrowRequestAsStaff({ requestId: request.requestId, staffId: staff.user_id, reason: "again" }), 409, "INVALID_STATE");
    });

    it("staff can cancel a pending request; a fulfilled one is refused", async () => {
      const student = await makeStudent();
      const book = await makeBook({ copies: 0 });
      const pending = await BorrowRequest.create({ user_id: student.user_id, book_id: book.book_id, status: "Pending", requested_days: 7 });
      const done = await cancelBorrowRequestAsStaff({ requestId: pending.request_id, staffId: staff.user_id, reason: "Duplicate" });
      assert.equal(done.status, "Cancelled");

      const loan = await makeLoan(student, day(5));
      await rejectsWith(cancelBorrowRequestAsStaff({ requestId: loan.request_id, staffId: staff.user_id, reason: "x" }), 409, "INVALID_STATE");
      await rejectsWith(cancelBorrowRequestAsStaff({ requestId: 999999999, staffId: staff.user_id, reason: "x" }), 404, "REQUEST_NOT_FOUND");
    });

    it("an approved request not picked up by its deadline expires and frees the copy", async () => {
      const student = await makeStudent();
      const request = await createBorrowRequest(student.user_id, (await makeBook()).book_id);
      await BorrowRequest.update({ pickup_deadline: new Date(Date.now() - 1000) }, { where: { request_id: request.requestId } });

      assert.ok((await expireStalePickups()) >= 1);
      assert.equal((await BorrowRequest.findByPk(request.requestId)).status, "Expired");
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Cancelled");
      assert.equal((await BookCopy.findByPk(request.assignedCopyId)).status, "Available");
      assert.ok(await Notification.findOne({ where: { user_id: student.user_id, type: "BORROW_REQUEST_EXPIRED" } }));
    });

    it("a pickup after the deadline is refused and the expiry is kept", async () => {
      const student = await makeStudent();
      const request = await createBorrowRequest(student.user_id, (await makeBook()).book_id);
      await BorrowRequest.update({ pickup_deadline: new Date(Date.now() - 1000) }, { where: { request_id: request.requestId } });

      await rejectsWith(pickupBook({ requestId: request.requestId, issuerId: staff.user_id }), 409, "PICKUP_EXPIRED");
      assert.equal((await BorrowRequest.findByPk(request.requestId)).status, "Expired");
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Cancelled");
      assert.equal((await BookCopy.findByPk(request.assignedCopyId)).status, "Available");
    });

    it("handover refuses a different copy's code and accepts the assigned one in any case", async () => {
      const student = await makeStudent();
      const book = await makeBook({ copies: 2 });
      const request = await createBorrowRequest(student.user_id, book.book_id);
      const assigned = await BookCopy.findByPk(request.assignedCopyId);
      const other = await BookCopy.findOne({ where: { book_id: book.book_id, copy_id: { [Op.ne]: assigned.copy_id } } });

      await rejectsWith(pickupBook({ requestId: request.requestId, issuerId: staff.user_id, copyBarcode: other.accession_no }), 422, "BARCODE_MISMATCH");
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Reserved");

      await pickupBook({ requestId: request.requestId, issuerId: staff.user_id, copyBarcode: ` ${assigned.accession_no.toLowerCase()} ` });
      assert.equal((await BorrowedBook.findByPk(request.borrowId)).status, "Borrowed");
    });
  });

  describe("Renewal", () => {
    it("extends the loan from its old due date", async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(2));
      const renewal = await createRenewal({ loanId: loan.borrow_id, userId: student.user_id, requestedDurationDays: 7 });
      assert.equal(renewal.status, "APPROVED");
      assert.equal(String((await BorrowedBook.findByPk(loan.borrow_id)).due_date).slice(0, 10), day(9));
    });

    it("refuses to renew an overdue loan", async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(-1));
      await rejectsWith(createRenewal({ loanId: loan.borrow_id, userId: student.user_id }), 409, "LOAN_OVERDUE");
    });

    it(`refuses to renew while another loan is more than ${OVERDUE_GRACE_DAYS} days overdue`, async () => {
      const student = await makeStudent();
      const loan = await makeLoan(student, day(2));
      await makeLoan(student, day(-(OVERDUE_GRACE_DAYS + 1)));
      await rejectsWith(createRenewal({ loanId: loan.borrow_id, userId: student.user_id }), 403, "OVERDUE_GRACE_EXCEEDED");
    });
  });
});
