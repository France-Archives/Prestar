// Server/tests/corReviewerNotices.test.js
// Staff are told when a COR enters the review queue, not on every re-upload of a Pending one.
import test from "node:test";
import assert from "node:assert/strict";
import { AcademicTerm, Notification, Student, StudentVerification, User } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import { deleteFromDrive, parseDriveRef } from "../utils/driveStorage.js";
import { getOrCreateTermForDate } from "../services/academicTermService.js";
import { assignRoles } from "../services/rbacService.js";
import app from "../app.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function upload(user) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/me/verifications`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${generateToken({ id: user.user_id, role: "Student" })}` },
      body: JSON.stringify({ image: PNG }),
    });
    return { status: res.status, json: await res.json() };
  } finally {
    server.close();
  }
}

test("COR re-uploads do not re-notify staff", async (t) => {
  const stamp = Date.now();
  const made = [];
  const files = [];
  const mkUser = async (role, tag, status = "Active") => {
    const u = await User.create({
      first_name: tag, last_name: "Cor", email: `${tag}_${stamp}@wmsu.edu.ph`, password_hash: "x",
      role, status, email_verified: true,
    });
    made.push(u.user_id);
    return u;
  };
  const mkStudent = async (tag) => {
    const u = await mkUser("Student", tag);
    await Student.create({ user_id: u.user_id, student_number: `${tag}-${stamp}`, college: "CCS", course: "BSCS", year_level: 2 });
    return u;
  };
  const lib = await mkUser("Librarian", "corlib");
  const admin = await mkUser("Admin", "coradm");
  const away = await mkUser("Librarian", "corinactive", "Inactive");
  // A student upgraded to librarian keeps users.role Student and reviews through COR_REVIEW.
  const upgraded = await mkStudent("corupg");
  await assignRoles(upgraded.user_id, { roleCodes: ["LIBRARIAN_CIRCULATION"] });
  const noticesFor = (user, verificationId) => Notification.count({
    where: { user_id: user.user_id, type: "COR_SUBMITTED", related_entity_id: verificationId },
  });
  // the DB guard wants a reviewer and a timestamp on Approved/Rejected
  const setStatus = (verificationId, status) =>
    StudentVerification.update({ status, reviewed_by: lib.user_id, reviewed_at: new Date() }, { where: { verification_id: verificationId } });
  const expectStaffNotices = async (verificationId, active, inactive = 0) => {
    assert.equal(await noticesFor(lib, verificationId), active, "librarian");
    assert.equal(await noticesFor(admin, verificationId), active, "admin");
    assert.equal(await noticesFor(away, verificationId), inactive, "inactive librarian");
    assert.equal(await noticesFor(upgraded, verificationId), active, "upgraded librarian");
  };

  const term = await getOrCreateTermForDate(new Date());
  const student = await mkStudent("cora");
  const first = await upload(student);
  files.push(first.json.proofFile);
  const vid = first.json.id;

  t.after(async () => {
    for (const f of files) if (parseDriveRef(f)) await deleteFromDrive(parseDriveRef(f));
    await StudentVerification.destroy({ where: { user_id: made } });
    await Notification.destroy({ where: { user_id: made } });
    await Student.destroy({ where: { user_id: made } });
    await User.destroy({ where: { user_id: made } }).catch(() => {});
  });

  await t.test("a first upload tells every Active staff member once, and not an Inactive one", async () => {
    assert.equal(first.status, 201);
    await expectStaffNotices(vid, 1);
    assert.equal(await noticesFor(student, vid), 1);
    const audienceOf = async (user) => (await Notification.findOne({ where: { user_id: user.user_id, related_entity_id: vid } })).audience;
    assert.equal(await audienceOf(upgraded), "Staff", "reviewer notice is a staff notice");
    assert.equal(await audienceOf(student), "Student", "the student's own notice stays in the student view");
  });

  await t.test("re-uploading while Pending does not tell staff again, but the student is still told", async () => {
    const again = await upload(student);
    files.push(again.json.proofFile);
    assert.equal(again.status, 201);
    assert.equal(String(again.json.id), String(vid));
    await expectStaffNotices(vid, 1);
    assert.equal(await noticesFor(student, vid), 2);
  });

  await t.test("a resubmission after Rejected or Expired tells staff again", async () => {
    await setStatus(vid, "Rejected");
    files.push((await upload(student)).json.proofFile);
    await expectStaffNotices(vid, 2);
    await setStatus(vid, "Expired");
    files.push((await upload(student)).json.proofFile);
    await expectStaffNotices(vid, 3);
  });

  await t.test("an Approved COR is refused and tells nobody", async () => {
    await setStatus(vid, "Approved");
    assert.equal((await upload(student)).status, 409);
    await expectStaffNotices(vid, 3);
  });

  await t.test("a new term's first upload tells staff again", async () => {
    const next = await getOrCreateTermForDate(new Date(Date.now() + 2 * 365 * 86400000));
    const previous = await AcademicTerm.findOne({ where: { status: "Active" } });
    await previous.update({ status: "Upcoming" });
    await next.update({ status: "Active" });
    try {
      const res = await upload(student);
      files.push(res.json.proofFile);
      assert.equal(res.status, 201);
      assert.notEqual(String(res.json.id), String(vid));
      await expectStaffNotices(res.json.id, 1);
    } finally {
      await next.update({ status: term.term_id === next.term_id ? "Active" : "Upcoming" });
      await previous.update({ status: "Active" });
    }
  });

  await t.test("a failing notification does not fail the upload", async () => {
    const other = await mkStudent("corb");
    const original = Notification.create;
    Notification.create = async () => { throw new Error("notifications are down"); };
    try {
      const res = await upload(other);
      files.push(res.json.proofFile);
      assert.equal(res.status, 201);
      assert.equal(res.json.status, "Pending");
    } finally {
      Notification.create = original;
    }
  });
});
