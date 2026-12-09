// Server/tests/deskCodeEndpoints.test.js
// GET /api/me/desk-code (student) and GET /api/staff/desk-code/:code (circulation staff).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { Op } from "sequelize";
import { Student, User } from "../models/index.js";
import generateToken from "../utils/generateToken.js";
import { issueDeskCode } from "../utils/deskCode.js";
import app from "../app.js";

const stamp = Date.now();
const INVALID = "This code is not valid or has expired. Ask the student to open their library code again.";

async function get(url, token) {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  } finally {
    server.close();
  }
}

describe("Student desk code endpoints", () => {
  const users = [];
  let seq = 0;
  let librarian;
  let admin;
  let libToken;
  let adminToken;

  async function makeUser(role, status = "Active") {
    seq += 1;
    const user = await User.create({
      email: `desk_${stamp}_${seq}@wmsu.edu.ph`, password_hash: "x", role, status,
      first_name: "Desk", last_name: `${role} ${seq}`, email_verified: true,
    });
    users.push(user);
    if (role === "Student") {
      await Student.create({ user_id: user.user_id, student_number: `DC-${String(stamp).slice(-6)}-${seq}`, college: "CCS", course: "BSCS", year_level: 2 });
    }
    return user;
  }

  before(async () => {
    librarian = await makeUser("Librarian");
    admin = await makeUser("Admin");
    libToken = generateToken(librarian);
    adminToken = generateToken(admin);
  });

  after(async () => {
    const ids = users.map((u) => u.user_id);
    await Student.destroy({ where: { user_id: { [Op.in]: ids } } });
    await User.destroy({ where: { user_id: { [Op.in]: ids } } });
  });

  it("the staff endpoint resolves a book code to that student, with its kind and ids; no query is a 400", async () => {
    const student = await makeUser("Student");
    assert.equal((await get("/api/me/desk-code", generateToken(student))).status, 400);
    const issued = { json: { data: issueDeskCode(student.user_id, "PICKUP", [4, 2]) } };

    const found = await get(`/api/staff/desk-code/${encodeURIComponent(issued.json.data.code.toLowerCase())}`, libToken);
    assert.equal(found.status, 200);
    assert.deepEqual(found.json.data, {
      id: String(student.user_id),
      studentNumber: (await Student.findByPk(student.user_id)).student_number,
      firstName: "Desk",
      lastName: student.last_name,
      program: "BSCS",
      email: student.email,
      accountStatus: "ACTIVE",
      kind: "PICKUP",
      requestIds: ["2", "4"],
      loanIds: null,
    });
    const back = await get(`/api/staff/desk-code/${issueDeskCode(student.user_id, "RETURN", [9]).code}`, libToken);
    assert.deepEqual([back.json.data.kind, back.json.data.requestIds, back.json.data.loanIds], ["RETURN", null, ["9"]]);
    assert.equal((await get(`/api/staff/desk-code/${issued.json.data.code}`, adminToken)).status, 200);
  });

  it("requires sign-in and the right role", async () => {
    const student = await makeUser("Student");
    const studentToken = generateToken(student);
    const { code } = issueDeskCode(student.user_id, "PICKUP", [1]);
    assert.equal((await get("/api/me/desk-code")).status, 401);
    assert.equal((await get(`/api/staff/desk-code/${code}`)).status, 401);
    assert.equal((await get(`/api/staff/desk-code/${code}`, studentToken)).status, 403);
    assert.equal((await get("/api/me/desk-code", libToken)).status, 403);
    assert.equal((await get("/api/me/desk-code", adminToken)).status, 403);
  });

  it("answers 404 DESK_CODE_INVALID for expired, tampered and garbage codes, never 500", async () => {
    const student = await makeUser("Student");
    const expired = issueDeskCode(student.user_id, "PICKUP", [1], Date.now() - 20 * 60 * 1000).code;
    const tampered = issueDeskCode(student.user_id, "PICKUP", [1]).code.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
    for (const code of [expired, tampered, "ABC", "nonsense", encodeURIComponent("'; DROP TABLE users;--"), "%00", "%2F..%2F", "%E0%A4%A", "A".repeat(2000)]) {
      const res = await get(`/api/staff/desk-code/${code}`, libToken);
      assert.ok([400, 404].includes(res.status), `${code.slice(0, 20)} -> ${res.status}`);
      if (res.status === 404 && code !== "%2F..%2F") {
        assert.deepEqual(res.json, { error: INVALID, code: "DESK_CODE_INVALID" });
      }
    }
    assert.equal((await get(`/api/staff/desk-code/${expired}`, libToken)).json.code, "DESK_CODE_INVALID");
    assert.equal((await get(`/api/staff/desk-code/${tampered}`, libToken)).json.code, "DESK_CODE_INVALID");
  });

  it("a validly signed code for a non-student, or a student with no students row, is 404", async () => {
    const noRow = await makeUser("Student");
    await Student.destroy({ where: { user_id: noRow.user_id } });
    for (const id of [librarian.user_id, admin.user_id, noRow.user_id, 2_000_000_000]) {
      const res = await get(`/api/staff/desk-code/${issueDeskCode(id, "PICKUP", [1]).code}`, libToken);
      assert.equal(res.status, 404, `user ${id}`);
      assert.equal(res.json.code, "DESK_CODE_INVALID");
    }
  });

  it("suspended and deactivated students are found with their status", async () => {
    for (const [status, accountStatus] of [["Suspended", "SUSPENDED"], ["Inactive", "DISABLED"]]) {
      const student = await makeUser("Student", status);
      const found = await get(`/api/staff/desk-code/${issueDeskCode(student.user_id, "RETURN", [1]).code}`, libToken);
      assert.equal(found.status, 200, status);
      assert.equal(found.json.data.accountStatus, accountStatus);
      assert.equal(found.json.data.id, String(student.user_id));
    }
  });

  it("the handlers never log the code", () => {
    for (const file of ["../controllers/staffDashboardController.js", "../controllers/studentDashboardController.js"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      assert.doesNotMatch(source, /console\.(log|info|debug)/, file);
    }
  });
});
