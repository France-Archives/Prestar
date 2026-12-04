// Server/tests/libraryDate.test.js
// "Today" is the library's (Asia/Manila) calendar day, not the UTC day: at 2026-12-04T17:30Z it is
// already Dec 5, 01:30 in Manila, so a loan due Dec 4 is overdue.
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
  Student,
  StudentVerification,
  User,
  sequelize,
} from "../models/index.js";
import { LIBRARY_TZ, addDays, daysBetween, libraryDate, startOfLibraryDay, todayInLibraryTz } from "../utils/libraryDate.js";
import { getStaffLoanDetails } from "../services/returnService.js";
import { createRenewal } from "../services/renewalService.js";
import { checkBorrowEligibility } from "../services/borrowEligibilityService.js";
import { sendLoanNotices } from "../services/loanNoticeService.js";
import { listMyBorrowedBooks } from "../services/borrowFlowService.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";

const stamp = Date.now();
const AFTER_MANILA_MIDNIGHT = new Date("2026-12-04T17:30:00Z"); // Dec 5, 01:30 in Manila
const BEFORE_MANILA_MIDNIGHT = new Date("2026-12-04T15:30:00Z"); // Dec 4, 23:30 in Manila

function atClock(now, fn) {
  mock.timers.enable({ apis: ["Date"], now });
  return Promise.resolve().then(fn).finally(() => mock.timers.reset());
}

describe("Library time zone (LIBRARY_TZ, default Asia/Manila)", () => {
  let staff, category, author, book;
  const users = [];
  let dueDec4, dueDec1;

  async function makeStudentWithLoan(seq, dueDate) {
    const user = await User.create({
      email: `tz_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "hash", role: "Student", status: "Active",
      first_name: "Tz", last_name: `Student ${seq}`, email_verified: true,
    });
    users.push(user);
    await Student.create({ user_id: user.user_id, student_number: `TZ-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 2 });
    const term = await getOrCreateTermForDate(new Date());
    await StudentVerification.create({
      user_id: user.user_id, term_id: term.term_id, proof_file: "cor.pdf", status: "Approved",
      reviewed_by: staff.user_id, reviewed_at: new Date(), valid_from: addDays(todayInLibraryTz(), -30), valid_until: term.end_date,
    });
    const copy = await BookCopy.create({ book_id: book.book_id, accession_no: `TZ-${stamp}-${seq}`, status: "Borrowed", condition_status: "Good" });
    const request = await BorrowRequest.create({ user_id: user.user_id, book_id: book.book_id, status: "Fulfilled", requested_days: 7 });
    return BorrowedBook.create({
      request_id: request.request_id, book_id: book.book_id, copy_id: copy.copy_id,
      borrow_date: new Date("2026-11-20T02:00:00Z"), due_date: dueDate, status: "Borrowed", issued_by: staff.user_id,
    });
  }

  before(async () => {
    staff = await User.create({
      email: `tz_staff_${stamp}@wmsu.edu.ph`, password_hash: "hash", role: "Librarian", status: "Active",
      first_name: "Tz", last_name: "Librarian", email_verified: true,
    });
    category = await Category.create({ category_name: `Tz ${stamp}` });
    author = await Author.create({ first_name: "Tz", last_name: `Author ${stamp}` });
    book = await Book.create({ title: `Tz Book ${stamp}`, isbn: `TZ-${stamp}`, category_id: category.category_id, author_id: author.author_id, status: "Active" });
    dueDec4 = await makeStudentWithLoan(1, "2026-12-04");
    dueDec1 = await makeStudentWithLoan(2, "2026-12-01");
  });

  after(async () => {
    const userIds = [...users.map((u) => u.user_id), staff.user_id];
    const borrowIds = [dueDec4.borrow_id, dueDec1.borrow_id];
    await Notification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await BorrowedBook.destroy({ where: { borrow_id: { [Op.in]: borrowIds } } });
    await BorrowRequest.destroy({ where: { book_id: book.book_id } });
    await StudentVerification.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await Student.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await BookCopy.destroy({ where: { book_id: book.book_id } });
    await book.destroy();
    await User.destroy({ where: { user_id: { [Op.in]: userIds } } });
    await author.destroy();
    await category.destroy();
    await sequelize.close();
  });

  it("date helpers and the database session use the Manila calendar day", async () => {
    // CURRENT_DATE in the borrow-eligibility trigger and timestamptz::date in the due-date CHECK follow this.
    const [{ tz }] = await sequelize.query("SELECT current_setting('TimeZone') AS tz", { type: sequelize.QueryTypes.SELECT });
    assert.equal(tz, LIBRARY_TZ);
    assert.equal(libraryDate(AFTER_MANILA_MIDNIGHT), "2026-12-05");
    assert.equal(libraryDate(BEFORE_MANILA_MIDNIGHT), "2026-12-04");
    assert.equal(startOfLibraryDay("2026-12-05").toISOString(), "2026-12-04T16:00:00.000Z");
    assert.equal(addDays("2026-12-30", 3), "2027-01-02");
    assert.equal(daysBetween("2026-12-04", "2026-12-05"), 1);
  });

  it("at 01:30 Manila (17:30 UTC the day before) today is Dec 5 and a loan due Dec 4 is overdue", () =>
    atClock(AFTER_MANILA_MIDNIGHT, async () => {
      assert.equal(todayInLibraryTz(), "2026-12-05");
      assert.equal((await getStaffLoanDetails(dueDec4.borrow_id)).overdueDays, 1);

      const mine = await listMyBorrowedBooks(users[0].user_id, {});
      assert.equal(mine.find((l) => String(l.borrowId) === String(dueDec4.borrow_id)).isOverdue, true);

      await assert.rejects(
        createRenewal({ loanId: dueDec4.borrow_id, userId: users[0].user_id, requestedDurationDays: 7 }),
        (err) => err.code === "LOAN_OVERDUE",
      );

      // Due Dec 1: 4 days overdue in Manila (only 3 by the UTC date), so beyond the 3-day grace.
      const eligibility = await checkBorrowEligibility(users[1].user_id);
      assert.ok(eligibility.reasons.some((r) => r.code === "OVERDUE_GRACE_EXCEEDED"));

      await sendLoanNotices();
      assert.equal(await Notification.count({ where: { type: "LOAN_OVERDUE", related_entity_type: "LOAN", related_entity_id: dueDec4.borrow_id } }), 1);
    }));

  it("at 23:30 Manila a loan due that day is not overdue yet", () =>
    atClock(BEFORE_MANILA_MIDNIGHT, async () => {
      assert.equal(todayInLibraryTz(), "2026-12-04");
      assert.equal((await getStaffLoanDetails(dueDec4.borrow_id)).overdueDays, 0);
      const eligibility = await checkBorrowEligibility(users[1].user_id);
      assert.ok(!eligibility.reasons.some((r) => r.code === "OVERDUE_GRACE_EXCEEDED"));
    }));
});
