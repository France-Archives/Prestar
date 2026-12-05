// Server/tests/accessLogRedaction.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { redactUrl } from "../app.js";

test("the access log never carries a student's library code", () => {
  const R = "[redacted]";
  const cases = [
    ["/api/staff/desk-code/3F-K7P4QX", `/api/staff/desk-code/${R}`],
    ["/api/staff/desk-code/3F-K7P4QX?x=1&y=2", `/api/staff/desk-code/${R}?x=1&y=2`],
    ["/api/staff/desk-code/3F-K7P4QX/", `/api/staff/desk-code/${R}/`],
    ["/api/staff/desk-code/3F%2DK7P4QX", `/api/staff/desk-code/${R}`],
    ["/API/STAFF/DESK-CODE/3F-K7P4QX", `/API/STAFF/DESK-CODE/${R}`],
    ["/api/staff/dashboard", "/api/staff/dashboard"],
    ["/api/staff/desk-codes-help", "/api/staff/desk-codes-help"],
    ["/api/staff/desk-code", "/api/staff/desk-code"],
    ["/api/staff/desk-code/", "/api/staff/desk-code/"],
    ["/api/me/desk-code", "/api/me/desk-code"],
  ];
  for (const [url, expected] of cases) assert.equal(redactUrl(url), expected, url);
});
