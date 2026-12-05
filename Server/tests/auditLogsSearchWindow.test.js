// Server/tests/auditLogsSearchWindow.test.js
// A free-text search without any date only looks at the last 12 months (library time).
import test from "node:test";
import assert from "node:assert/strict";
import { AuditLog, sequelize } from "../models/index.js";
import { getAuditLogs } from "../services/auditLogService.js";
import { addDays, startOfLibraryDay, todayInLibraryTz } from "../utils/libraryDate.js";

test("audit search window", async (t) => {
  const tag = `auditwindow-${Date.now()}`;
  t.after(() => sequelize.query("DELETE FROM audit_logs WHERE user_agent = :tag", { replacements: { tag } }));

  const today = todayInLibraryTz();
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 12);
  const boundary = d.toISOString().slice(0, 10);
  const monthsAgo = (n) => { const x = new Date(`${today}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() - n); return x; };
  const minutes = (date, m) => new Date(date.getTime() + m * 60000);

  const seed = [
    ["recent", new Date()],
    ["eleven", monthsAgo(11)],
    ["thirteen", monthsAgo(13)],
    ["old", monthsAgo(36)],
    ["onBoundary", minutes(startOfLibraryDay(boundary), 30)], // 00:30 Manila on the first included day
    ["beforeBoundary", minutes(startOfLibraryDay(boundary), -30)], // 23:30 Manila the day before
  ];
  for (const [name, created_at] of seed) {
    await AuditLog.create({ entity_table: "system", action: "MANUAL_AUDIT", new_values: { summary: `${tag} ${name}` }, user_agent: tag, created_at });
  }
  const names = (r) => r.data.map((x) => x.summary.replace(`${tag} `, "")).sort();

  await t.test("search with no dates sees 11 months but not 13, and says so", async () => {
    const r = await getAuditLogs({ search: tag });
    assert.deepEqual(names(r), ["eleven", "onBoundary", "recent"]);
    assert.equal(r.meta.total, 3);
    assert.equal(r.meta.searchFrom, boundary);
  });

  await t.test("blank dates count as no dates", async () => {
    const r = await getAuditLogs({ search: tag, from: "", to: " " });
    assert.equal(r.meta.searchFrom, boundary);
    assert.equal(r.meta.total, 3);
  });

  await t.test("an explicit from-date reaches back and sets no automatic window", async () => {
    const r = await getAuditLogs({ search: tag, from: addDays(today, -365 * 4) });
    assert.deepEqual(names(r), ["beforeBoundary", "eleven", "old", "onBoundary", "recent", "thirteen"].sort());
    assert.equal("searchFrom" in r.meta, false);
  });

  await t.test("only `to` given: no automatic window", async () => {
    const r = await getAuditLogs({ search: tag, to: today });
    assert.equal(r.meta.total, 6);
    assert.equal("searchFrom" in r.meta, false);
  });

  await t.test("no search: old rows are listed and there is no searchFrom", async () => {
    const oldDay = monthsAgo(36).toISOString().slice(0, 10);
    const r = await getAuditLogs({ from: oldDay, to: oldDay, pageSize: 100 });
    assert.ok(r.data.some((x) => x.summary === `${tag} old`));
    assert.equal("searchFrom" in r.meta, false);
    const plain = await getAuditLogs({});
    assert.equal("searchFrom" in plain.meta, false);
  });
});
