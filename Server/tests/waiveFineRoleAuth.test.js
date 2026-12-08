import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { User, Penalty, Payment, Notification, sequelize } from "../models/index.js";
import penaltyRoutes from "../routes/penaltyRoutes.js";

const JWT_SECRET = "supersecretjwtkeythatislongerthan32chars!";
process.env.JWT_SECRET = JWT_SECRET;

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/fines", penaltyRoutes);
  return app;
}

async function request(app, { method, url, token, body }) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, async () => {
      const port = server.address().port;
      try {
        const headers = { "Content-Type": "application/json" };
        if (token) headers["Authorization"] = `Bearer ${token}`;
        const res = await fetch(`http://127.0.0.1:${port}${url}`, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        server.close();
        resolve({ status: res.status, text, json });
      } catch (err) {
        server.close();
        reject(err);
      }
    });
  });
}

// RBAC: permissions come from user_roles -> role_permissions; fake that query.
function accessRows(roleCode, permissions) {
  return async (sql) => (String(sql).includes("user_roles")
    ? permissions.map((permission) => ({ role_id: 1, role_code: roleCode, role_name: roleCode, permission }))
    : []);
}

test("Permission check on POST /api/fines/:id/waive (no DB required)", async (t) => {
  const app = createTestApp();

  await t.test("rejects a librarian without FINE_WAIVE with 403", async (context) => {
    context.mock.method(User, "findByPk", async (id) => ({
      user_id: id,
      email: "librarian@wmsu.edu.ph",
      role: "Librarian",
      status: "Active",
    }));
    context.mock.method(sequelize, "query", accessRows("LIBRARIAN_FULL", ["CIRCULATION", "CATALOG_MANAGE", "COR_REVIEW", "FINE_PAYMENT", "SHELF_MANAGE"]));

    const token = jwt.sign({ id: 101 }, JWT_SECRET);
    const res = await request(app, {
      method: "POST",
      url: "/api/fines/42/waive",
      token,
      body: { reason: "Mistake" },
    });

    assert.equal(res.status, 403);
    assert.match(res.json?.error || "", /permission/);
  });

  await t.test("allows a caller with FINE_WAIVE", async (context) => {
    context.mock.method(User, "findByPk", async (id) => ({
      user_id: id,
      email: "admin@wmsu.edu.ph",
      role: "Admin",
      status: "Active",
    }));

    // Fake transaction: runs afterCommit hooks (notifications) once the callback succeeds.
    context.mock.method(sequelize, "transaction", async (cb) => {
      const hooks = [];
      const result = await cb({ afterCommit: (fn) => hooks.push(fn) });
      for (const hook of hooks) await hook();
      return result;
    });
    context.mock.method(sequelize, "query", accessRows("ADMIN", ["FINE_PAYMENT", "FINE_WAIVE"]));

    // No open online checkout to close (stopOnlinePayment).
    context.mock.method(Payment, "findOne", async () => null);
    context.mock.method(Penalty, "findByPk", async () => {
      const penaltyObj = {
        penalty_id: 42,
        penalty_type: "LOST",
        amount: "50.00",
        balance: "50.00",
        status: "Unpaid",
        borrow: {
          book: { title: "Test Book" },
          request: { user_id: 303 },
        },
        async update(fields) {
          Object.assign(this, fields);
        },
        toJSON() {
          return {
            penalty_id: this.penalty_id,
            penalty_type: this.penalty_type,
            amount: this.amount,
            balance: this.status === "Waived" ? "0.00" : this.balance,
            status: this.status,
            waive_remarks: this.waive_remarks,
          };
        },
      };
      return penaltyObj;
    });

    context.mock.method(Notification, "create", async () => ({
      notification_id: 1,
      get: () => ({ notification_id: 1, type: "FINE_WAIVED", title: "Fine waived", message: "waived" }),
      toJSON: () => ({}),
    }));

    const token = jwt.sign({ id: 202 }, JWT_SECRET);
    const res = await request(app, {
      method: "POST",
      url: "/api/fines/42/waive",
      token,
      body: { reason: "Damaged book waiver approved by admin" },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json?.message, "Penalty waived successfully.");
    assert.equal(res.json?.fine?.status, "Waived");
  });
});
