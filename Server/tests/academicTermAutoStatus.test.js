// Server/tests/academicTermAutoStatus.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { AcademicTerm, sequelize } from "../models/index.js";
import {
  TERM_ENDED_COR_REASON,
  computeTermStatus,
  createAcademicTerm,
  syncAcademicTermStatuses,
  updateAcademicTerm,
} from "../services/academicTermService.js";

test("computeTermStatus uses Asia/Manila date, not UTC", () => {
  // 2026-12-31T15:59:59Z === 2026-12-31 23:59:59 Asia/Manila
  const justBeforeManilaMidnight = new Date("2026-12-31T15:59:59Z");
  assert.equal(computeTermStatus("2026-08-01", "2026-12-31", justBeforeManilaMidnight), "Active");
  assert.equal(computeTermStatus("2027-01-01", "2027-05-31", justBeforeManilaMidnight), "Upcoming");

  // 2026-12-31T16:00:00Z === 2027-01-01 00:00:00 Asia/Manila (still Dec 31 in UTC!)
  const manilaNewYear = new Date("2026-12-31T16:00:00Z");
  assert.equal(computeTermStatus("2026-08-01", "2026-12-31", manilaNewYear), "Completed");
  assert.equal(computeTermStatus("2027-01-01", "2027-05-31", manilaNewYear), "Active");

  // Gap date with no covering term
  assert.equal(computeTermStatus("2027-06-01", "2027-07-31", "2027-08-15"), "Completed");
  assert.equal(computeTermStatus("2027-09-01", "2027-12-31", "2027-08-15"), "Upcoming");
});

test("syncAcademicTermStatuses transitions Dec 31 -> Jan 1 -> gap date and closes Pending CORs", async () => {
  // In-memory simulation of academic_terms + student_verifications enforcing the
  // single-active-term unique index so ordering bugs fail immediately.
  const terms = [
    { term_id: 1, term_name: "1st Semester 2026-2027", start_date: "2026-08-01", end_date: "2026-12-31", status: "Active" },
    { term_id: 2, term_name: "2nd Semester 2026-2027", start_date: "2027-01-01", end_date: "2027-05-31", status: "Upcoming" },
    { term_id: 3, term_name: "Summer Term 2026-2027", start_date: "2027-06-01", end_date: "2027-07-31", status: "Upcoming" },
    { term_id: 4, term_name: "1st Semester 2025-2026", start_date: "2025-08-01", end_date: "2025-12-31", status: "Completed" },
  ];
  const verifications = [
    { verification_id: 101, user_id: 50, term_id: 1, status: "Pending", remarks: null, reviewed_at: null },
    { verification_id: 102, user_id: 51, term_id: 2, status: "Pending", remarks: null, reviewed_at: null },
  ];

  const origTransaction = sequelize.transaction;
  const origQuery = sequelize.query;

  sequelize.transaction = async (fn) => fn({ _fakeTx: true });
  sequelize.query = async (sql, { replacements = {} } = {}) => {
    const todayStr = replacements.todayStr;
    if (/UPDATE public\.academic_terms[\s\S]*SET status = 'Completed'/i.test(sql)) {
      const changed = [];
      for (const t of terms) {
        if (t.end_date < todayStr && t.status !== "Completed") {
          t.status = "Completed";
          changed.push({ term_id: t.term_id });
        }
      }
      return [changed];
    }
    if (/UPDATE public\.academic_terms[\s\S]*SET status = 'Upcoming'/i.test(sql)) {
      const changed = [];
      for (const t of terms) {
        if (t.start_date > todayStr && t.status !== "Upcoming") {
          t.status = "Upcoming";
          changed.push({ term_id: t.term_id });
        }
      }
      return [changed];
    }
    if (/UPDATE public\.academic_terms[\s\S]*SET status = 'Active'/i.test(sql)) {
      const changed = [];
      for (const t of terms) {
        if (t.start_date <= todayStr && t.end_date >= todayStr && t.status !== "Active") {
          const alreadyActive = terms.some((other) => other.term_id !== t.term_id && other.status === "Active");
          if (alreadyActive) {
            throw new Error("duplicate key value violates unique constraint uq_academic_terms_single_active");
          }
          t.status = "Active";
          changed.push({ term_id: t.term_id });
        }
      }
      return [changed];
    }
    if (/UPDATE public\.student_verifications sv/i.test(sql)) {
      const changed = [];
      for (const sv of verifications) {
        const term = terms.find((t) => t.term_id === sv.term_id);
        if (
          sv.status === "Pending" &&
          term &&
          (term.status === "Completed" || term.end_date < todayStr)
        ) {
          sv.status = "Rejected";
          sv.remarks = replacements.reason;
          sv.reviewed_at = replacements.closedAt;
          changed.push({
            verification_id: sv.verification_id,
            user_id: sv.user_id,
            term_id: sv.term_id,
          });
        }
      }
      return [changed];
    }
    throw new Error(`Unexpected SQL in test: ${sql}`);
  };

  try {
    // 1. Fake "today" = Dec 31, 2026 (inclusive end of Term 1)
    const dec31 = await syncAcademicTermStatuses("2026-12-31", { notify: false });
    assert.deepEqual(dec31.completedIds, []);
    assert.deepEqual(dec31.activatedIds, []);
    assert.equal(terms[0].status, "Active");
    assert.equal(terms[1].status, "Upcoming");
    assert.equal(terms[2].status, "Upcoming");
    assert.equal(terms[3].status, "Completed");
    assert.equal(verifications[0].status, "Pending");

    // 2. Fake "today" = Jan 1, 2027 (Term 1 -> Completed, Term 2 -> Active, Term 1 Pending COR closed)
    const jan1 = await syncAcademicTermStatuses("2027-01-01", { notify: false });
    assert.deepEqual(jan1.completedIds, [1]);
    assert.deepEqual(jan1.activatedIds, [2]);
    assert.equal(terms[0].status, "Completed");
    assert.equal(terms[1].status, "Active");
    assert.equal(terms[2].status, "Upcoming");
    assert.equal(terms[3].status, "Completed");
    assert.equal(jan1.closedVerifications.length, 1);
    assert.equal(jan1.closedVerifications[0].verification_id, 101);
    assert.equal(verifications[0].status, "Rejected");
    assert.equal(verifications[0].remarks, TERM_ENDED_COR_REASON);
    assert.equal(verifications[1].status, "Pending");

    // Repeat Jan 1 sync is idempotent
    const jan1Repeat = await syncAcademicTermStatuses("2027-01-01", { notify: false });
    assert.deepEqual(jan1Repeat.completedIds, []);
    assert.deepEqual(jan1Repeat.activatedIds, []);
    assert.deepEqual(jan1Repeat.closedVerifications, []);

    // 3. Fake "today" = Aug 15, 2027 (gap with no term covering it)
    const gap = await syncAcademicTermStatuses("2027-08-15", { notify: false });
    assert.deepEqual(gap.completedIds, [2, 3]);
    assert.deepEqual(gap.activatedIds, []);
    assert.equal(terms.filter((t) => t.status === "Active").length, 0);
    assert.equal(terms[0].status, "Completed");
    assert.equal(terms[1].status, "Completed");
    assert.equal(terms[2].status, "Completed");
    assert.equal(terms[3].status, "Completed");
    assert.equal(verifications[1].status, "Rejected");
    assert.equal(verifications[1].remarks, TERM_ENDED_COR_REASON);
  } finally {
    sequelize.transaction = origTransaction;
    sequelize.query = origQuery;
  }
});

test("createAcademicTerm and updateAcademicTerm reject manual status and overlapping dates", async () => {
  const origFindOne = AcademicTerm.findOne;
  const origFindByPk = AcademicTerm.findByPk;

  const existingTerm = {
    term_id: 1,
    term_name: "1st Semester 2026-2027",
    start_date: "2026-08-01",
    end_date: "2026-12-31",
    cor_deadline: "2026-08-15",
    status: "Active",
  };
  const secondTerm = {
    term_id: 2,
    term_name: "2nd Semester 2026-2027",
    start_date: "2027-01-01",
    end_date: "2027-05-31",
    cor_deadline: "2027-01-31",
    status: "Upcoming",
  };

  AcademicTerm.findOne = async ({ where }) => {
    if (where?.term_name) return null; // no duplicate name
    // Overlap query: start_date <= endDate AND end_date >= startDate
    if (where?.start_date && where?.end_date) {
      return existingTerm;
    }
    return null;
  };
  AcademicTerm.findByPk = async (id) => (id === 2 ? secondTerm : null);

  try {
    // Manual status rejected on create (422)
    await assert.rejects(
      () =>
        createAcademicTerm(
          {
            name: "Manual Create Test",
            startDate: "2035-08-01",
            endDate: "2035-12-31",
            corDeadline: "2035-08-31",
            status: "Active",
          },
          164,
        ),
      (err) => err.status === 422 && /automatically/i.test(err.message),
    );

    // Overlapping dates rejected on create (409)
    await assert.rejects(
      () =>
        createAcademicTerm(
          {
            name: "Overlap Create Test",
            startDate: "2026-12-31",
            endDate: "2027-01-15",
            corDeadline: "2027-01-05",
          },
          164,
        ),
      (err) => err.status === 409 && /overlap/i.test(err.message),
    );

    // Manual status rejected on update (422)
    await assert.rejects(
      () => updateAcademicTerm(2, { status: "Completed" }, 164),
      (err) => err.status === 422 && /automatically/i.test(err.message),
    );

    // Overlapping dates rejected on update (409)
    await assert.rejects(
      () =>
        updateAcademicTerm(
          2,
          { startDate: "2026-12-15", endDate: "2027-05-31", corDeadline: "2027-01-31" },
          164,
        ),
      (err) => err.status === 409 && /overlap/i.test(err.message),
    );
  } finally {
    AcademicTerm.findOne = origFindOne;
    AcademicTerm.findByPk = origFindByPk;
  }
});
