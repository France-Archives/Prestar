// Librarian applications: public apply + email code, admin review. Real HTTP against the app, fake mailers (never Gmail).
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcrypt";
import { Op, QueryTypes } from "sequelize";
import { EmailOtp, Librarian, LibrarianApplication, Notification, Student, User, sequelize } from "../models/index.js";
import { setLibrarianApplicationMailer } from "../services/librarianApplicationService.js";
import { buildLibrarianApplicationDecisionEmail } from "../services/gmailService.js";
import { signupOtpPolicy } from "../services/signupService.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

const stamp = Date.now();
const PASSWORD = "Sup3rSecret99";
const PREFIX = `lat_${stamp}_`;
const emailOf = (tag) => `${PREFIX}${tag}@wmsu.edu.ph`;
const LIKE = "lat\\_%@wmsu.edu.ph";
let seq = 0;
let ipSeq = 0;

// ─── fakes and helpers ────────────────────────────────────────────────────────
const codes = [];
const decisions = [];
const failures = { code: false, decision: false };
setLibrarianApplicationMailer({
  sendCode: async (to, code, firstName) => {
    if (failures.code) throw new Error("smtp down");
    codes.push({ to, code, firstName });
    return { sent: true };
  },
  sendDecision: async (to, details) => {
    if (failures.decision) throw new Error("smtp down");
    decisions.push({ to, ...details });
    return { sent: true };
  },
});
function reset() {
  codes.length = 0;
  decisions.length = 0;
  failures.code = false;
  failures.decision = false;
}

// Every call comes from its own address (trust proxy = 1) so the per-IP limiters stay out of the way.
async function http(method, url, { token, body } = {}) {
  ipSeq += 1;
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once("listening", resolve));
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method,
      headers: {
        "X-Forwarded-For": `10.${stamp % 200}.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  } finally {
    server.close();
  }
}

const applyBody = (email, over = {}) => ({
  firstName: "Lia", lastName: `Reyes${stamp}`, email, employeeNumber: `EMP-${stamp}-${(seq += 1)}`, password: PASSWORD, ...over,
});
const apply = (email, over) => http("POST", "/api/auth/librarian-applications", { body: applyBody(email, over) });
const verify = (email, code) => http("POST", "/api/auth/librarian-applications/verify", { body: { email, code } });
const otpRow = (email) => EmailOtp.findOne({ where: { email: email.toLowerCase() } });
const otpCount = (email) => EmailOtp.count({ where: { email: email.toLowerCase() } });
const lastCode = () => codes[codes.length - 1].code;
const userCount = (email) => User.count({ where: { email: email.toLowerCase() } });
const appRows = (email) => LibrarianApplication.unscoped().findAll({ where: { email: email.toLowerCase() } });
const approve = (token, id, roleCode = "LIBRARIAN_FULL") =>
  http("POST", `/api/admin/librarian-applications/${id}/approve`, { token, body: roleCode === undefined ? {} : { roleCode } });
const reject = (token, id, reason) =>
  http("POST", `/api/admin/librarian-applications/${id}/reject`, { token, body: reason === undefined ? {} : { reason } });
const auditRows = (action, entityId) => sequelize.query(
  "SELECT * FROM audit_logs WHERE entity_table = 'librarian_applications' AND action = :action AND entity_id = :entityId",
  { replacements: { action, entityId: String(entityId) }, type: QueryTypes.SELECT },
);
const roleCodesOf = (userId) => sequelize.query(
  "SELECT r.code FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id WHERE ur.user_id = :userId ORDER BY r.code",
  { replacements: { userId }, type: QueryTypes.SELECT },
).then((rows) => rows.map((r) => r.code));

/** Apply + verify through the API; returns the Pending application. */
async function submit(tag, over) {
  const email = emailOf(tag);
  const body = applyBody(email, over);
  assert.equal((await http("POST", "/api/auth/librarian-applications", { body })).status, 200);
  assert.equal((await verify(email, lastCode())).status, 201);
  const [row] = await appRows(email);
  return { email, id: String(row.application_id), employeeNumber: body.employeeNumber };
}

const makeUser = async (tag, role, extra = {}) => User.create({
  email: emailOf(tag), password_hash: "x", role, status: "Active", first_name: "Test", last_name: tag, email_verified: true, ...extra,
});

async function cleanup() {
  const users = await User.findAll({ where: { email: { [Op.like]: PREFIX.replace(/_/g, "\\_") + "%" } }, attributes: ["user_id"] });
  const staleUsers = await User.findAll({ where: sequelize.literal(`email LIKE '${LIKE}'`), attributes: ["user_id"] });
  const ids = [...new Set([...users, ...staleUsers].map((u) => u.user_id))];
  const apps = await LibrarianApplication.findAll({ where: sequelize.literal(`email LIKE '${LIKE}'`), attributes: ["application_id"] });
  const appIds = apps.map((a) => String(a.application_id));
  if (appIds.length) {
    await sequelize.query("DELETE FROM notifications WHERE related_entity_type = 'LIBRARIAN_APPLICATION' AND related_entity_id::text IN (:appIds)", { replacements: { appIds } });
    await sequelize.query("DELETE FROM audit_logs WHERE entity_table = 'librarian_applications' AND entity_id IN (:appIds)", { replacements: { appIds } });
  }
  await sequelize.query("DELETE FROM notifications WHERE message LIKE :m", { replacements: { m: `%Reyes${stamp}%` } });
  await sequelize.query("DELETE FROM librarian_applications WHERE email LIKE :like", { replacements: { like: LIKE } });
  if (ids.length) {
    await sequelize.query("DELETE FROM audit_logs WHERE actor_user_id IN (:ids) OR (entity_table IN ('users','librarians','students','user_roles') AND entity_id IN (:sids))",
      { replacements: { ids, sids: ids.map(String) } });
    await Notification.destroy({ where: { user_id: ids } });
    await sequelize.query("DELETE FROM user_roles WHERE user_id IN (:ids)", { replacements: { ids } });
    await Librarian.destroy({ where: { user_id: ids } });
    await Student.destroy({ where: { user_id: ids } });
  }
  await sequelize.query("DELETE FROM librarians WHERE employee_number LIKE :e", { replacements: { e: `EMP-${stamp}-%` } });
  await sequelize.query("DELETE FROM email_otps WHERE email LIKE :like", { replacements: { like: LIKE } });
  if (ids.length) await User.destroy({ where: { user_id: ids } });
}

// The shared preload closes the pool in its own after() hook, so cleanup also runs as the last test.
await cleanup();
const admin = await makeUser("admin", "Admin");
const otherAdmin = await makeUser("admin2", "Admin");
const inactiveAdmin = await makeUser("admin3", "Admin", { status: "Inactive" });
const student = await makeUser("student", "Student");
const circ = await makeUser("librarian", "Librarian");
const adminToken = generateToken(admin);
const studentToken = generateToken(student);
const librarianToken = generateToken(circ);

// ─── LA1–LA7 apply and verify ─────────────────────────────────────────────────
test("LA1 apply rejects bad input with 400 and stores nothing", async () => {
  reset();
  const cases = {
    "non-wmsu email": { email: `${PREFIX}a1@gmail.com` },
    "short password": { password: "abc1" },
    "no digit": { password: "OnlyLettersHere" },
    "no letter": { password: "123456789" },
    "missing first name": { firstName: "" },
    "blank last name": { lastName: "   " },
    "last name too long": { lastName: "x".repeat(101) },
    "missing employee number": { employeeNumber: undefined },
    "employee number too long": { employeeNumber: "9".repeat(51) },
  };
  for (const [label, over] of Object.entries(cases)) {
    const email = over.email ?? emailOf("la1");
    const res = await apply(email, over);
    assert.equal(res.status, 400, `${label}: ${res.text}`);
    assert.equal(await otpCount(email), 0, `${label} left an OTP row`);
  }
  assert.equal(codes.length, 0);
});

test("LA2 apply with an existing account's email is 409 and stores nothing", async () => {
  reset();
  for (const email of [student.email, student.email.toUpperCase()]) {
    const res = await apply(email);
    assert.equal(res.status, 409, res.text);
  }
  assert.equal(await otpCount(student.email), 0);
  assert.equal(codes.length, 0);
});

test("LA3 apply emails one 6-digit code and stores only hashes under the librarian_application purpose", async () => {
  reset();
  const email = emailOf("la3");
  const res = await apply(email);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.cooldownSeconds, signupOtpPolicy.cooldownMs / 1000);
  assert.equal(res.json.email, email);
  assert.equal(codes.length, 1);
  assert.equal(codes[0].to, email);
  assert.match(codes[0].code, /^\d{6}$/);
  const row = await otpRow(email);
  assert.equal(row.signup_payload.purpose, "librarian_application");
  assert.equal(row.signup_payload.employee_number.startsWith("EMP-"), true);
  assert.match(row.signup_payload.password_hash, /^\$2[aby]\$/);
  assert.notEqual(row.signup_payload.password_hash, PASSWORD);
  assert.equal(await bcrypt.compare(PASSWORD, row.signup_payload.password_hash), true);
  assert.equal(JSON.stringify(row.toJSON()).includes(PASSWORD), false);
  assert.equal(await bcrypt.compare(codes[0].code, row.otp_hash), true);
  assert.equal(res.text.includes(PASSWORD), false);
  // A different password may not take over the waiting application; same password gets the cooldown.
  assert.equal((await apply(email, { password: "Another1Pass" })).status, 409);
  assert.equal((await apply(email)).status, 429);
  assert.equal(codes.length, 1);
});

test("LA4 student signup, password reset and the application flow never act on each other's rows", async () => {
  reset();
  // application row vs student endpoints
  const email = emailOf("la4");
  assert.equal((await apply(email)).status, 200);
  const code = lastCode();
  const before = (await otpRow(email)).toJSON();
  const stuVerify = await http("POST", "/api/auth/signup/verify-otp", { body: { email, otp: code } });
  assert.notEqual(stuVerify.status, 200, stuVerify.text);
  assert.notEqual(stuVerify.status, 201, stuVerify.text);
  assert.equal(await userCount(email), 0);
  const stuSignup = await http("POST", "/api/auth/signup", {
    body: {
      studentNumber: `LA4-${stamp}`, firstName: "Sam", lastName: "Student", email, password: PASSWORD, college: "College of Computer Studies", course: "BS Information Technology", yearLevel: 1,
      termsAccepted: true, privacyPolicyAccepted: true,
    },
  });
  assert.equal(stuSignup.status, 409, stuSignup.text);
  const stuResend = await http("POST", "/api/auth/signup/resend-otp", { body: { email } });
  assert.equal(stuResend.status, 200);
  const reset1 = await http("POST", "/api/auth/reset-password", { body: { email, otp: code, password: "Brand1NewPass", confirmPassword: "Brand1NewPass" } });
  assert.ok(reset1.status >= 400, reset1.text);
  const standalone = await http("POST", "/api/otp/verify", { body: { email, otp: code } });
  assert.ok(standalone.status >= 400, standalone.text);
  const after = (await otpRow(email)).toJSON();
  assert.deepEqual(after, before, "the application row must be untouched");
  assert.equal(await Student.count({ where: { student_number: `LA4-${stamp}` } }), 0);
  assert.equal(codes.length, 1, "no other flow may email on this row");

  // student-signup row and password-reset row vs the application endpoints
  const rows = {
    student: { email: emailOf("la4s"), payload: { email: emailOf("la4s"), password_hash: await bcrypt.hash(PASSWORD, 4), first_name: "S", last_name: "S", student_number: "S-1" } },
    reset: { email: emailOf("la4r"), payload: { purpose: "password_reset" } },
  };
  for (const { email: rowEmail, payload } of Object.values(rows)) {
    await EmailOtp.create({
      email: rowEmail, otp_hash: await bcrypt.hash("654321", 4), signup_payload: payload,
      expires_at: new Date(Date.now() + 600000), attempts: 0, resend_count: 1, last_sent_at: new Date(Date.now() - 600000), created_at: new Date(),
    });
    const snapshot = (await otpRow(rowEmail)).toJSON();
    assert.equal((await verify(rowEmail, "654321")).status, 404);
    assert.equal((await http("POST", "/api/auth/librarian-applications/resend", { body: { email: rowEmail } })).status, 200);
    assert.equal((await apply(rowEmail)).status, 409);
    assert.deepEqual((await otpRow(rowEmail)).toJSON(), snapshot, "a foreign row must be untouched");
    assert.equal((await appRows(rowEmail)).length, 0);
    assert.equal(await userCount(rowEmail), 0);
  }
  assert.equal(codes.length, 1);
});

test("LA5 verify: wrong code counts attempts and locks, expired code is refused", async () => {
  reset();
  const email = emailOf("la5");
  assert.equal((await apply(email)).status, 200);
  const good = lastCode();
  const wrong = good === "111111" ? "222222" : "111111";
  for (let n = 1; n <= 5; n += 1) {
    const res = await verify(email, wrong);
    assert.equal(res.status, 400, res.text);
    assert.equal((await otpRow(email)).attempts, n);
  }
  // At the limit even the right code no longer works.
  assert.equal((await verify(email, good)).status, 400);
  assert.equal((await appRows(email)).length, 0);

  const email2 = emailOf("la5b");
  assert.equal((await apply(email2)).status, 200);
  await EmailOtp.update({ expires_at: new Date(Date.now() - 1000) }, { where: { email: email2 } });
  assert.equal((await verify(email2, lastCode())).status, 400);
  assert.equal((await appRows(email2)).length, 0);
});

test("LA6 verify with the right code creates one Pending application and notifies every active admin", async () => {
  reset();
  const tag = "la6";
  const email = emailOf(tag);
  assert.equal((await apply(`${PREFIX}LA6@WMSU.edu.ph`)).status, 200);
  const res = await verify(`${PREFIX}LA6@WMSU.edu.ph`, lastCode());
  assert.equal(res.status, 201, res.text);
  assert.deepEqual(res.json, { message: "Application sent. You will get an email once an admin reviews it." });
  assert.equal(/password|hash/i.test(res.text), false);
  const rows = await appRows(email);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "Pending");
  assert.equal(rows[0].email, email);
  assert.match(rows[0].password_hash, /^\$2/);
  assert.equal(await otpCount(email), 0);
  const id = String(rows[0].application_id);

  const audits = await auditRows("LIBRARIAN_APPLICATION_SUBMITTED", id);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].actor_user_id, null);
  assert.equal(JSON.stringify(audits[0]).includes(rows[0].password_hash), false);

  // notifications run after commit; give them a moment
  const admins = await User.findAll({ where: { role: "Admin", status: "Active" }, attributes: ["user_id"] });
  assert.ok(admins.length >= 2);
  for (let i = 0; i < 20; i += 1) {
    if (await Notification.count({ where: { type: "LIBRARIAN_APPLICATION_SUBMITTED", related_entity_id: id } }) >= admins.length) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const a of admins) {
    const n = await Notification.findOne({ where: { user_id: a.user_id, type: "LIBRARIAN_APPLICATION_SUBMITTED", related_entity_id: id } });
    assert.ok(n, `admin ${a.user_id} got no notification`);
    assert.equal(n.title, "New librarian application");
    assert.equal(n.related_entity_type, "LIBRARIAN_APPLICATION");
    assert.equal(n.message, `Lia Reyes${stamp} applied to be a librarian.`);
  }
  for (const other of [inactiveAdmin, student, circ]) {
    assert.equal(await Notification.count({ where: { user_id: other.user_id, type: "LIBRARIAN_APPLICATION_SUBMITTED" } }), 0);
  }
});

test("LA7 a Pending application blocks apply and verify; concurrent verifies make exactly one", async () => {
  reset();
  const first = await submit("la7");
  assert.equal((await apply(first.email)).status, 409);
  assert.equal(codes.length, 1);
  // A code that was already waiting cannot turn into a second Pending application.
  await EmailOtp.create({
    email: first.email, otp_hash: await bcrypt.hash("123456", 4), expires_at: new Date(Date.now() + 600000), attempts: 0,
    resend_count: 1, last_sent_at: new Date(), created_at: new Date(),
    signup_payload: { purpose: "librarian_application", email: first.email, first_name: "L", last_name: "R", employee_number: "X-1", password_hash: await bcrypt.hash(PASSWORD, 4) },
  });
  assert.equal((await verify(first.email, "123456")).status, 409);
  assert.equal((await appRows(first.email)).length, 1);

  const email = emailOf("la7b");
  assert.equal((await apply(email)).status, 200);
  const code = lastCode();
  const results = await Promise.all([verify(email, code), verify(email, code)]);
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status >= 400).length, 1);
  assert.equal((await appRows(email)).length, 1);
});

// ─── LA8–LA14 admin review ────────────────────────────────────────────────────
test("LA8 approving creates the librarian with exactly the chosen role and the applicant can sign in", async () => {
  reset();
  const a = await submit("la8");
  const res = await approve(adminToken, a.id, "LIBRARIAN_FULL");
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.emailSent, true);
  assert.equal(res.json.data.status, "Approved");
  assert.equal(res.json.data.roleCode, "LIBRARIAN_FULL");
  assert.equal(/password|hash/i.test(res.text), false);
  const user = await User.findOne({ where: { email: a.email } });
  assert.equal(user.role, "Librarian");
  assert.equal(user.status, "Active");
  assert.equal(user.email_verified, true);
  assert.equal((await Librarian.findByPk(user.user_id)).employee_number, a.employeeNumber);
  assert.deepEqual(await roleCodesOf(user.user_id), ["LIBRARIAN_FULL"]);
  const login = await http("POST", "/api/auth/login", { body: { email: a.email, password: PASSWORD } });
  assert.equal(login.status, 200, login.text);
  const [row] = await appRows(a.email);
  assert.equal(row.status, "Approved");
  assert.equal(row.password_hash, null);
  assert.equal(String(row.user_id), String(user.user_id));
  assert.equal(String(row.reviewed_by), String(admin.user_id));
  assert.equal(row.approved_role_code, "LIBRARIAN_FULL");
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].approved, true);
  assert.equal(decisions[0].to, a.email);
  assert.equal(decisions[0].loginUrl.endsWith("/login"), true);
  const audits = await auditRows("LIBRARIAN_APPLICATION_APPROVED", a.id);
  assert.equal(audits.length, 1);
  assert.equal(String(audits[0].actor_user_id), String(admin.user_id));

  const b = await submit("la8b");
  assert.equal((await approve(adminToken, b.id, "LIBRARIAN_CIRCULATION")).status, 200);
  const userB = await User.findOne({ where: { email: b.email } });
  assert.deepEqual(await roleCodesOf(userB.user_id), ["LIBRARIAN_CIRCULATION"]);
});

test("LA9 approving with a missing or unsupported role is 400 and creates nothing", async () => {
  reset();
  const a = await submit("la9");
  for (const roleCode of ["ADMIN", "STUDENT", "librarian_full", "", undefined, 7]) {
    const res = await http("POST", `/api/admin/librarian-applications/${a.id}/approve`, { token: adminToken, body: roleCode === undefined ? {} : { roleCode } });
    assert.equal(res.status, 400, `${roleCode}: ${res.text}`);
  }
  assert.equal(await userCount(a.email), 0);
  assert.equal(await Librarian.count({ where: { employee_number: a.employeeNumber } }), 0);
  assert.equal((await appRows(a.email))[0].status, "Pending");
  assert.equal(decisions.length, 0);
});

test("LA10 an application can be decided only once, even concurrently", async () => {
  reset();
  const a = await submit("la10");
  assert.equal((await approve(adminToken, a.id)).status, 200);
  assert.equal((await approve(adminToken, a.id)).status, 409);
  assert.equal((await reject(adminToken, a.id, "late")).status, 409);
  assert.equal((await appRows(a.email))[0].status, "Approved");
  assert.equal(decisions.length, 1);

  const b = await submit("la10b");
  const results = await Promise.all([approve(adminToken, b.id), approve(adminToken, b.id)]);
  assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => r.status)));
  assert.equal(results.filter((r) => r.status === 409).length, 1);
  assert.equal(await userCount(b.email), 1);
  assert.equal(await Librarian.count({ where: { employee_number: b.employeeNumber } }), 1);

  const c = await submit("la10c");
  assert.equal((await reject(adminToken, c.id, "no")).status, 200);
  assert.equal((await approve(adminToken, c.id)).status, 409);
  assert.equal(await userCount(c.email), 0);
});

test("LA11 an account created before approval makes approval 409 and leaves the application Pending", async () => {
  reset();
  const a = await submit("la11");
  await makeUser("la11", "Student");
  const res = await approve(adminToken, a.id);
  assert.equal(res.status, 409, res.text);
  assert.equal((await appRows(a.email))[0].status, "Pending");
  assert.equal(await userCount(a.email), 1);
  assert.equal(decisions.length, 0);
});

test("LA12 an employee number already used by a librarian makes approval 409", async () => {
  reset();
  const a = await submit("la12");
  const holder = await makeUser("la12holder", "Librarian");
  await Librarian.create({ user_id: holder.user_id, employee_number: a.employeeNumber });
  const res = await approve(adminToken, a.id);
  assert.equal(res.status, 409, res.text);
  assert.equal(await userCount(a.email), 0);
  assert.equal((await appRows(a.email))[0].status, "Pending");
  assert.equal(decisions.length, 0);
});

test("LA13 rejecting needs a reason, stores it, drops the hash and emails it escaped", async () => {
  reset();
  const a = await submit("la13");
  for (const reason of [undefined, "", "   ", "x".repeat(501)]) {
    const res = await reject(adminToken, a.id, reason);
    assert.equal(res.status, 400, `${String(reason).slice(0, 5)}: ${res.text}`);
  }
  assert.equal((await appRows(a.email))[0].status, "Pending");
  const res = await reject(adminToken, a.id, "  <b>Missing ID</b>  ");
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.emailSent, true);
  assert.equal(res.json.data.status, "Rejected");
  assert.equal(res.json.data.reason, "<b>Missing ID</b>");
  const [row] = await appRows(a.email);
  assert.equal(row.status, "Rejected");
  assert.equal(row.review_reason, "<b>Missing ID</b>");
  assert.equal(row.password_hash, null);
  assert.equal(String(row.reviewed_by), String(admin.user_id));
  assert.equal(await userCount(a.email), 0);
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].approved, false);
  assert.equal(decisions[0].reason, "<b>Missing ID</b>");
  assert.equal((await auditRows("LIBRARIAN_APPLICATION_REJECTED", a.id)).length, 1);

  const { html, subject } = buildLibrarianApplicationDecisionEmail({ firstName: "<i>Li</i>", approved: false, reason: "<b>Missing ID</b>" });
  assert.equal(html.includes("&lt;b&gt;Missing ID&lt;/b&gt;"), true);
  assert.equal(html.includes("<b>"), false);
  assert.equal(html.includes("<i>"), false);
  assert.equal(subject, "Update on your Prestar librarian application");
  const ok = buildLibrarianApplicationDecisionEmail({ firstName: "Li", approved: true, loginUrl: "http://x.test/login" });
  assert.equal(ok.subject, "Your Prestar librarian application was approved");
  assert.equal(ok.html.includes("http://x.test/login"), true);
});

test("LA14 a failing decision email never undoes the decision", async () => {
  reset();
  failures.decision = true;
  const a = await submit("la14");
  const res = await approve(adminToken, a.id);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.emailSent, false);
  assert.equal(res.json.data.status, "Approved");
  assert.equal(await userCount(a.email), 1);
  assert.equal((await appRows(a.email))[0].status, "Approved");
  const b = await submit("la14b");
  const rej = await reject(adminToken, b.id, "nope");
  assert.equal(rej.status, 200);
  assert.equal(rej.json.emailSent, false);
  assert.equal((await appRows(b.email))[0].status, "Rejected");
});

// ─── LA15–LA18 access, list, re-apply, login ──────────────────────────────────
test("LA15 admin endpoints need USER_MANAGE", async () => {
  reset();
  const a = await submit("la15");
  const calls = [
    ["GET", "/api/admin/librarian-applications", undefined],
    ["POST", `/api/admin/librarian-applications/${a.id}/approve`, { roleCode: "LIBRARIAN_FULL" }],
    ["POST", `/api/admin/librarian-applications/${a.id}/reject`, { reason: "no" }],
  ];
  for (const [method, url, body] of calls) {
    assert.equal((await http(method, url, { body })).status, 401, `anon ${url}`);
    assert.equal((await http(method, url, { body, token: studentToken })).status, 403, `student ${url}`);
    assert.equal((await http(method, url, { body, token: librarianToken })).status, 403, `librarian ${url}`);
  }
  assert.equal((await appRows(a.email))[0].status, "Pending");
  assert.equal(await userCount(a.email), 0);
});

test("LA16 list filters by status, pages with meta and never leaks a password", async () => {
  reset();
  const p1 = await submit("la16a");
  const p2 = await submit("la16b");
  const rej = await submit("la16c");
  assert.equal((await reject(adminToken, rej.id, "Not staff")).status, 200);
  const appr = await submit("la16d");
  assert.equal((await approve(adminToken, appr.id, "LIBRARIAN_CIRCULATION")).status, 200);
  await sequelize.query("UPDATE librarian_applications SET submitted_at = now() + interval '1 day' WHERE application_id = :id", { replacements: { id: p2.id } });

  const list = (qs = "") => http("GET", `/api/admin/librarian-applications${qs}`, { token: adminToken });
  const dflt = await list();
  assert.equal(dflt.status, 200, dflt.text);
  assert.ok(dflt.json.data.every((x) => x.status === "Pending"));
  const ids = dflt.json.data.map((x) => x.id);
  assert.ok(ids.includes(p1.id) && ids.includes(p2.id));
  assert.ok(!ids.includes(rej.id) && !ids.includes(appr.id));
  assert.ok(ids.indexOf(p2.id) < ids.indexOf(p1.id), "newest first");
  const pendingTotal = await LibrarianApplication.count({ where: { status: "Pending" } });
  assert.deepEqual(dflt.json.meta, { page: 1, pageSize: 20, total: pendingTotal });
  const shape = dflt.json.data.find((x) => x.id === p1.id);
  assert.deepEqual(Object.keys(shape).sort(), ["email", "employeeNumber", "firstName", "id", "lastName", "reason", "reviewedAt", "reviewedBy", "roleCode", "status", "submittedAt", "userId"]);
  assert.equal(shape.reviewedBy, null);

  const rejected = await list("?status=Rejected&pageSize=100");
  const rr = rejected.json.data.find((x) => x.id === rej.id);
  assert.ok(rejected.json.data.every((x) => x.status === "Rejected"));
  assert.equal(rr.reason, "Not staff");
  assert.deepEqual(rr.reviewedBy, { id: String(admin.user_id), name: `${admin.first_name} ${admin.last_name}` });
  assert.ok(rr.reviewedAt);
  const approved = await list("?status=Approved&pageSize=100");
  const ar = approved.json.data.find((x) => x.id === appr.id);
  assert.equal(ar.roleCode, "LIBRARIAN_CIRCULATION");
  assert.ok(ar.userId);

  const all = await list("?status=all&pageSize=100");
  assert.equal(all.json.meta.total, await LibrarianApplication.count());
  const paged = await list("?status=all&page=2&pageSize=1");
  assert.deepEqual(paged.json.meta, { page: 2, pageSize: 1, total: all.json.meta.total });
  assert.equal(paged.json.data.length, 1);
  assert.equal(paged.json.data[0].id, all.json.data[1].id);

  for (const res of [dflt, rejected, approved, all, paged]) assert.equal(/password|hash|\$2[aby]\$/i.test(res.text), false);
  assert.equal((await list("?status=bogus")).status, 400);
  assert.equal((await list("?page=0")).status, 400);
  assert.equal((await list("?page=abc")).status, 400);
});

test("LA17 a rejected person can apply and verify again", async () => {
  reset();
  const a = await submit("la17");
  assert.equal((await reject(adminToken, a.id, "Resubmit with the right ID")).status, 200);
  assert.equal((await apply(a.email, { employeeNumber: a.employeeNumber })).status, 200);
  assert.equal((await verify(a.email, lastCode())).status, 201);
  const rows = await appRows(a.email);
  assert.deepEqual(rows.map((r) => r.status).sort(), ["Pending", "Rejected"]);
});

test("LA18 an applicant cannot sign in while Pending or after rejection", async () => {
  reset();
  const a = await submit("la18");
  const pending = await http("POST", "/api/auth/login", { body: { email: a.email, password: PASSWORD } });
  assert.equal(pending.status, 401, pending.text);
  assert.equal((await reject(adminToken, a.id, "no")).status, 200);
  const rejected = await http("POST", "/api/auth/login", { body: { email: a.email, password: PASSWORD } });
  assert.equal(rejected.status, 401, rejected.text);
});

// ─── extra: delivery failure and resend ───────────────────────────────────────
test("LA19 a code that cannot be emailed is 503 and leaves no row; resend restores the old code on failure", async () => {
  reset();
  const email = emailOf("la19");
  failures.code = true;
  assert.equal((await apply(email)).status, 503);
  assert.equal(await otpCount(email), 0);
  failures.code = false;

  assert.equal((await apply(email)).status, 200);
  const resend = () => http("POST", "/api/auth/librarian-applications/resend", { body: { email } });
  const tooSoon = await resend();
  assert.equal(tooSoon.status, 429);
  const old = (await otpRow(email)).otp_hash;
  await EmailOtp.update({ last_sent_at: new Date(Date.now() - 200000) }, { where: { email } });
  failures.code = true;
  assert.equal((await resend()).status, 503);
  assert.equal((await otpRow(email)).otp_hash, old);
  failures.code = false;
  const ok = await resend();
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.cooldownSeconds, signupOtpPolicy.cooldownMs / 1000);
  assert.equal(codes.length, 2);
  assert.equal((await verify(email, lastCode())).status, 201);
});

test("LA99 cleanup", async () => {
  setLibrarianApplicationMailer(null);
  await cleanup();
  assert.equal(await LibrarianApplication.count({ where: sequelize.literal(`email LIKE '${LIKE}'`) }), 0);
});
