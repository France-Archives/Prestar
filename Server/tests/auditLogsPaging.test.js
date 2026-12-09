// Server/tests/auditLogsPaging.test.js
// The audit log filters, orders and pages in SQL. The test keeps a copy of the old read-everything
// implementation (oldGetAuditLogs) and checks the new service returns the same rows and totals.
import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { AuditLog, User, Admin, sequelize } from "../models/index.js";
import { getAuditLogs, interpretAction, extractActorUserId } from "../services/auditLogService.js";
import { addDays, startOfLibraryDay } from "../utils/libraryDate.js";
import generateToken from "../utils/generateToken.js";
import app from "../app.js";

async function http(method, url, headers = {}) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch {}
        server.close();
        resolve({ status: res.status, json });
      } catch (err) {
        server.close();
        reject(err);
      }
    });
  });
}

// the service drops secret-looking keys (password, hash, token, otp, ...) from the old/new values it returns
const SENSITIVE = /(pass(word)?|hash|token|secret|salt|otp|pin|api[_-]?key|auth[_-]?code|session)/i;
function sanitize(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map(sanitize);
  if (typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !SENSITIVE.test(k)).map(([k, x]) => [k, sanitize(x)]));
}

// ---- the old implementation, only the library-day date bounds differ ----
async function oldGetAuditLogs({ from, to, actorRole, action, search, page = 1, pageSize = 15 }) {
  const rows = await sequelize.query(
    `SELECT a.*, u.user_id AS u_id, u.first_name, u.last_name, u.role, u.email FROM audit_logs a
     LEFT JOIN users u ON u.user_id = a.actor_user_id ORDER BY a.created_at DESC, a.audit_id DESC`,
    { type: "SELECT" },
  );
  const ids = new Set();
  for (const r of rows) if (!r.u_id) { const id = extractActorUserId(r); if (id) ids.add(id); }
  const users = ids.size ? await User.findAll({ where: { user_id: [...ids] } }) : [];
  const userMap = new Map(users.map((u) => [Number(u.user_id), u]));
  let formatted = rows.map((raw) => {
    let actorUser = raw.u_id ? raw : null;
    let effectiveActorId = raw.actor_user_id ? Number(raw.actor_user_id) : null;
    if (!actorUser) {
      effectiveActorId = extractActorUserId(raw);
      if (effectiveActorId && userMap.has(effectiveActorId)) actorUser = userMap.get(effectiveActorId);
    }
    const actorName = actorUser
      ? `${actorUser.first_name || ""} ${actorUser.last_name || ""}`.trim() || actorUser.email || "Staff User"
      : "System";
    const actorRoleUpper = actorUser?.role
      ? actorUser.role.toUpperCase()
      : (raw.entity_table === "penalties" || raw.entity_table === "payments" ? "LIBRARIAN" : "ADMIN");
    const interpreted = interpretAction(raw);
    return {
      id: String(raw.audit_id), auditId: String(raw.audit_id),
      actorUserId: effectiveActorId ? String(effectiveActorId) : "",
      actorName, actorRole: actorRoleUpper, action: interpreted.action,
      rawAction: raw.action ? String(raw.action) : interpreted.action, entityType: interpreted.entityType,
      entityTable: raw.entity_table ? String(raw.entity_table) : undefined,
      entityId: raw.entity_id ? String(raw.entity_id) : null, summary: interpreted.summary,
      oldValues: sanitize(raw.old_values), newValues: sanitize(raw.new_values),
      createdAt: new Date(raw.created_at).toISOString(),
    };
  });
  if (from) formatted = formatted.filter((i) => new Date(i.createdAt) >= startOfLibraryDay(from));
  if (to) formatted = formatted.filter((i) => new Date(i.createdAt) < startOfLibraryDay(addDays(to, 1)));
  if (actorRole) formatted = formatted.filter((i) => i.actorRole === actorRole.trim().toUpperCase());
  if (action) {
    const t = action.trim().toUpperCase();
    formatted = formatted.filter((i) => i.action.toUpperCase().includes(t));
  }
  if (search) {
    const q = search.trim().toLowerCase();
    formatted = formatted.filter((i) => [i.summary, i.actorName, i.action, i.entityType].some((v) => v.toLowerCase().includes(q)));
  }
  const offset = (page - 1) * pageSize;
  return { data: formatted.slice(offset, offset + pageSize), total: formatted.length };
}

test("Audit log paging, filters and parity with the old implementation", async (t) => {
  const stamp = Date.now();
  const tag = `auditpaging-${stamp}`;
  const hash = await bcrypt.hash("Password123!", 4);
  const mk = (role, first, last) => User.create({
    first_name: first, last_name: last, email: `${tag}-${role}@prestar.edu`, password_hash: hash,
    role, status: "Active", email_verified: true,
  });
  const A = await mk("Admin", "Ada", `Admin${stamp}`);
  await Admin.create({ user_id: A.user_id, employee_number: `ADM-${String(stamp).slice(-6)}` });
  const L = await mk("Librarian", "Lia", `Lib${stamp}`);
  const S = await mk("Student", "Stu", `Student${stamp}`);
  const adminHeaders = { Authorization: `Bearer ${generateToken(A)}` };

  const seeded = [];
  const insert = async (rows) => {
    const created = await AuditLog.bulkCreate(rows.map((r) => ({ user_agent: tag, ...r })), { returning: true });
    seeded.push(...created.map((c) => c.audit_id));
    return created;
  };
  t.after(async () => {
    await sequelize.query("DELETE FROM audit_logs WHERE user_agent = :tag", { replacements: { tag } });
    await User.destroy({ where: { user_id: [A.user_id, L.user_id, S.user_id] } }).catch(() => {});
  });

  // ---- mixed seed: every interpretAction branch, every actor shape ----
  const a = A.user_id, l = L.user_id, s = S.user_id;
  const templates = [
    ["penalties", "INSERT", { penalty_type: "Late", amount: 50, reason: "late" }, null, l],
    ["penalties", "UPDATE", { status: "Waived", waive_remarks: "hardship", amount: 50, waived_by: l }, null, null],
    ["penalties", "UPDATE", { status: "Paid" }, null, l],
    ["penalties", "UPDATE", { status: "Unpaid" }, null, null],
    ["payments", "INSERT", { amount: 50, receipt_no: `OR-${stamp}`, received_by: String(l) }, null, null],
    ["payments", "UPDATE", { payment_status: "Voided", void_reason: "typo", amount: 5 }, null, a],
    ["borrow_requests", "INSERT", { book_id: 1 }, null, s],
    ["borrow_requests", "UPDATE", { status: "Approved" }, null, l],
    ["borrow_requests", "UPDATE", { status: "Rejected", remarks: "nope" }, null, l],
    ["borrow_requests", "UPDATE", { status: "Cancelled" }, null, s],
    ["borrow_requests", "UPDATE", { status: "Pending" }, null, null],
    ["borrowed_books", "INSERT", { copy_id: 3 }, null, l],
    ["borrowed_books", "UPDATE", { status: "Returned" }, null, l],
    ["borrowed_books", "UPDATE", { status: "Lost" }, null, l],
    ["borrowed_books", "UPDATE", { status: "Active" }, null, null],
    ["returned_books", "INSERT", { condition_status: "Damaged", borrow_id: 9 }, null, l],
    ["student_verifications", "INSERT", {}, null, s],
    ["student_verifications", "UPDATE", { status: "Approved", reviewed_by: l }, null, null],
    ["student_verifications", "UPDATE", { status: "Rejected", remarks: "blurry" }, null, l],
    ["student_verifications", "UPDATE", { status: "Pending" }, null, null],
    ["books", "INSERT", { title: "Zebra Book", isbn: "123" }, null, a],
    ["books", "UPDATE", { title: "Zebra Book" }, null, a],
    ["books", "DELETE", null, { title: "Zebra Book" }, a],
    ["book_copies", "INSERT", { accession_no: "ACC-1" }, null, a],
    ["book_copies", "UPDATE", { accession_no: "ACC-1", status: "Lost" }, null, a],
    ["book_copies", "DELETE", null, { accession_no: "ACC-1" }, a],
    ["categories", "INSERT", { category_name: "Poetry" }, null, a],
    ["categories", "UPDATE", { category_name: "Poetry" }, null, a],
    ["authors", "INSERT", { first_name: "Ana", last_name: "Reyes" }, null, a],
    ["authors", "UPDATE", { first_name: "Ana", last_name: "Reyes" }, null, a],
    ["librarians", "INSERT", { user_id: 7 }, null, a],
    ["librarians", "UPDATE", { user_id: 7 }, null, a],
    ["admins", "INSERT", { user_id: 8 }, null, a],
    ["users", "UPDATE", { status: "Suspended", first_name: "Zed" }, { status: "Active" }, a],
    ["users", "UPDATE", { status: "Active", first_name: "Zed" }, { status: "Active" }, a],
    ["users", "INSERT", { role: "Student", email: "z@z.z" }, null, null],
    ["users", "DELETE", null, { first_name: "Gone" }, a],
    ["academic_terms", "INSERT", { term_name: "1st Sem" }, null, a],
    ["academic_terms", "UPDATE", { term_name: "1st Sem" }, null, a],
    ["reservations", "INSERT", {}, null, s],
    ["reservations", "UPDATE", {}, null, s],
    ["renewals", "INSERT", {}, null, s],
    ["widgets", "WIDGET_ZAP", { x: 1 }, null, a],
    ["widgets", "insert", { x: 1 }, null, null],
    ["system", "MANUAL_AUDIT", { summary: "Custom thing happened" }, null, a],
    ["system", "MANUAL_AUDIT", { summary: "Another custom thing", action: "custom_act" }, null, null],
    // actor only in JSON: valid string id after invalid ones, negative, zero, words, old_values
    ["payments", "INSERT", { received_by: "12abc", issued_by: String(s), amount: 1 }, null, null],
    ["payments", "INSERT", { received_by: -5, waived_by: 0, created_by: null, amount: 1 }, null, null],
    ["penalties", "UPDATE", { status: "Unpaid" }, { reviewed_by: l }, null],
    ["penalties", "UPDATE", { status: "Unpaid", received_by: 987654321 }, null, null],
  ];
  const rows = templates.map(([entity_table, action, new_values, old_values, actor], i) => ({
    entity_table, action, new_values, old_values, actor_user_id: actor,
    entity_id: String(1000 + i),
    // five Manila days; every third row shares its minute with the previous one
    created_at: new Date(Date.UTC(2031, 2, 1 + (i % 5), 1, Math.floor(i / 3), 0)),
  }));
  await insert(rows);
  const days = ["2031-03-01", "2031-03-02", "2031-03-03", "2031-03-04", "2031-03-05"];

    async function assertParity(p, label) {
    const oldAll = await oldGetAuditLogs({ ...p, page: 1, pageSize: 100000 });
    const newAll = [];
    let total;
    for (let page = 1; ; page++) {
      const r = await getAuditLogs({ ...p, page, pageSize: 7 });
      total = r.meta.total;
      newAll.push(...r.data);
      if (!r.data.length || newAll.length >= total) break;
    }
    assert.equal(total, oldAll.total, `${label}: total`);
    assert.deepEqual(newAll, oldAll.data, `${label}: rows`);
  }

  await t.test("1. every filter and combination returns what the old implementation returned", async () => {
    const cases = [
      {},
      { from: days[1] }, { to: days[2] }, { from: days[1], to: days[3] }, { from: days[2], to: days[2] },
      { actorRole: "ADMIN" }, { actorRole: "librarian" }, { actorRole: " STUDENT " }, { actorRole: "NOBODY" },
      { action: "FINE" }, { action: "loan_returned" }, { action: "BOOK_COPY" }, { action: "USER_" }, { action: "CUSTOM_ACT" },
      { action: "WIDGET" }, { action: "_" }, { action: "%" }, { action: "ZZZ" },
      { search: "waived" }, { search: "ZEBRA" }, { search: `Lib${stamp}` }, { search: "system" }, { search: "custom" },
      { search: "book_copy" }, { search: "100%" }, { search: "nothing-matches-this" },
      { actorRole: "LIBRARIAN", action: "FINE" }, { actorRole: "ADMIN", search: "book" },
      { from: days[0], to: days[1], actorRole: "LIBRARIAN", action: "LOAN", search: "loan" },
      { from: days[3], search: "updated" },
    ];
    // inside the seeded days (the shared table is large); a case with its own dates keeps them
    for (const c of cases) await assertParity({ from: days[0], to: days[4], ...c }, JSON.stringify(c));
    // and over the whole table: the first page and the total
    for (const c of [{}, { actorRole: "ADMIN" }, { action: "LOAN" }, { search: "zebra" }]) {
      const oldAll = await oldGetAuditLogs({ ...c, page: 1, pageSize: 100 });
      const now = await getAuditLogs({ ...c, page: 1, pageSize: 100 });
      assert.equal(now.meta.total, oldAll.total, `whole table ${JSON.stringify(c)}`);
      assert.deepEqual(now.data, oldAll.data, `whole table ${JSON.stringify(c)}`);
    }
  });

  await t.test("2. pages cover every row exactly once, newest first, including equal created_at", async () => {
    const ties = new Date(Date.UTC(2033, 5, 1, 0, 0, 0));
    await insert(Array.from({ length: 23 }, (_, i) => ({
      entity_table: "renewals", action: "INSERT", entity_id: String(i), actor_user_id: s, created_at: ties,
    })));
    const seen = [];
    for (let page = 1; page <= 5; page++) {
      const r = await getAuditLogs({ from: "2033-06-01", to: "2033-06-01", page, pageSize: 5 });
      assert.equal(r.meta.total, 23);
      seen.push(...r.data.map((d) => Number(d.id)));
    }
    assert.equal(seen.length, 23);
    assert.equal(new Set(seen).size, 23);
    assert.deepEqual(seen, [...seen].sort((x, y) => y - x), "audit_id descending breaks the tie");
  });

  await t.test("3. the total counts the filtered rows, not the whole table", async () => {
    const all = await getAuditLogs({ pageSize: 1 });
    const fines = await getAuditLogs({ action: "FINE_", from: days[0], to: days[4], pageSize: 1 });
    assert.ok(fines.meta.total > 0 && fines.meta.total < all.meta.total);
    const searched = await getAuditLogs({ search: "zebra", pageSize: 1 });
    assert.equal(searched.meta.total, 3);
    assert.equal(searched.data.length, 1);
  });

  await t.test("4. a page past the end is empty with the right total", async () => {
    for (const p of [{}, { search: "zebra" }]) {
      const r = await getAuditLogs({ ...p, from: days[0], to: days[4], page: 9999, pageSize: 10 });
      assert.deepEqual(r.data, []);
      assert.equal(r.meta.page, 9999);
      assert.ok(r.meta.total > 0);
    }
    const res = await http("GET", "/api/admin/audit-logs?page=99999&pageSize=10", adminHeaders);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.data, []);
  });

  await t.test("5. odd paging parameters give defaults or caps, never a 500", async () => {
    const check = async (qs, page, pageSize) => {
      const res = await http("GET", `/api/admin/audit-logs?${qs}`, adminHeaders);
      assert.equal(res.status, 200, qs);
      assert.equal(res.json.meta.page, page, qs);
      assert.equal(res.json.meta.pageSize, pageSize, qs);
      assert.ok(res.json.data.length <= pageSize, qs);
    };
    await check("pageSize=0", 1, 15);
    await check("pageSize=-5", 1, 1);
    await check("pageSize=abc", 1, 15);
    await check("pageSize=100000", 1, 100);
    await check("page=x", 1, 15);
    await check("page=-1", 1, 15);
    await check("page=99999999999999999999999&pageSize=100", 1_000_000, 100);
    await check("from=garbage&to=2031-13-45&search=%00&action=%27&actorRole=%25", 1, 15);
  });

  await t.test("6. a date is a whole library day: 23:59 Manila is in, 00:00 the next day is out", async () => {
    const manila = (iso) => new Date(`${iso}+08:00`);
    const [lastMinute, midnight, justBefore] = await insert([
      { entity_table: "renewals", action: "INSERT", actor_user_id: s, created_at: manila("2032-04-10T23:59:00") },
      { entity_table: "renewals", action: "INSERT", actor_user_id: s, created_at: manila("2032-04-11T00:00:00") },
      { entity_table: "renewals", action: "INSERT", actor_user_id: s, created_at: manila("2032-04-09T23:59:59") },
    ]);
    const day10 = (await getAuditLogs({ from: "2032-04-10", to: "2032-04-10" })).data.map((d) => d.id);
    assert.deepEqual(day10, [String(lastMinute.audit_id)]);
    const day11 = (await getAuditLogs({ from: "2032-04-11", to: "2032-04-11" })).data.map((d) => d.id);
    assert.deepEqual(day11, [String(midnight.audit_id)]);
    const day9 = (await getAuditLogs({ to: "2032-04-09", from: "2032-04-01" })).data.map((d) => d.id);
    assert.deepEqual(day9, [String(justBefore.audit_id)]);
  });

  await t.test("7. rows without an actor column still show the actor named inside the JSON", async () => {
    const r = await getAuditLogs({ from: days[0], to: days[4], pageSize: 100, search: "" });
    const byEntity = (id) => r.data.find((d) => d.entityId === String(id));
    const idx = (table, pred) => templates.findIndex((tpl) => tpl[0] === table && pred(tpl));
    const waived = byEntity(1000 + idx("penalties", (tpl) => tpl[2]?.status === "Waived"));
    assert.equal(waived.actorName, `Lia Lib${stamp}`);
    assert.equal(waived.actorRole, "LIBRARIAN");
    assert.equal(waived.actorUserId, String(l));
    const issued = byEntity(1000 + idx("payments", (tpl) => tpl[2]?.issued_by));
    assert.equal(issued.actorName, `Stu Student${stamp}`);
    assert.equal(issued.actorRole, "STUDENT");
    const unknown = byEntity(1000 + idx("penalties", (tpl) => tpl[2]?.received_by));
    assert.equal(unknown.actorName, "System");
    assert.equal(unknown.actorUserId, "987654321");
    assert.equal(unknown.actorRole, "LIBRARIAN");
    // and a role filter finds them through the JSON actor too
    const students = await getAuditLogs({ actorRole: "STUDENT", from: days[0], to: days[4], pageSize: 100 });
    assert.ok(students.data.some((d) => d.id === issued.id));
  });

  await t.test("8. POST /api/admin/audit-logs no longer exists", async () => {
    const res = await http("POST", "/api/admin/audit-logs", adminHeaders);
    assert.equal(res.status, 404);
  });

  await t.test("9. a page of a big log runs a LIMIT query and answers fast", async () => {
    await sequelize.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_table, entity_id, new_values, user_agent, created_at)
       SELECT :actor, 'INSERT', 'renewals', g::text, '{}'::jsonb, :tag, TIMESTAMPTZ '2034-01-01' + g * interval '1 second'
       FROM generate_series(1, 5000) g`,
      { replacements: { actor: s, tag } },
    );
    await sequelize.query("ANALYZE audit_logs");
    const statements = [];
    const original = sequelize.options.logging;
    sequelize.options.logging = (sql) => statements.push(sql);
    const started = Date.now();
    const res = await http("GET", "/api/admin/audit-logs?page=3&pageSize=20&from=2034-01-01&to=2034-01-02", adminHeaders);
    const ms = Date.now() - started;
    sequelize.options.logging = original;
    assert.equal(res.status, 200);
    assert.equal(res.json.data.length, 20);
    assert.equal(res.json.meta.total, 5000);
    assert.ok(statements.some((q) => /FROM audit_logs/.test(q) && /LIMIT 20 OFFSET 40/.test(q)), "page query has LIMIT/OFFSET");
    assert.ok(ms < 1000, `took ${ms} ms`);
  });
});
