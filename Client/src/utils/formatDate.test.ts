import { describe, expect, it } from "vitest";

import { dateKey, formatDate, formatDateTime, formatTime, todayKey, toDateInputValue } from "@/utils/formatDate";

describe("formatDate", () => {
  it("shows a timestamp on its Manila calendar day", () => {
    // 17:00 UTC on Oct 9 is already Oct 10 in Manila (UTC+8)
    expect(formatDate("2026-10-09T17:00:00Z")).toBe("Oct 10, 2026");
  });

  it("shows a date-only value as that exact day", () => {
    expect(formatDate("2026-10-10")).toBe("Oct 10, 2026");
  });

  it("shows a dash for empty or invalid input", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not a date")).toBe("—");
    expect(formatDateTime(undefined)).toBe("—");
    expect(formatTime("nope")).toBe("—");
  });

  it("shows date and time in Manila", () => {
    expect(formatDateTime("2026-10-10T03:16:00Z")).toBe("Oct 10, 2026, 11:16 AM");
    expect(formatTime("2026-10-10T03:16:00Z")).toBe("11:16 AM");
  });
});

describe("dateKey", () => {
  it("gives the Manila calendar date of a timestamp", () => {
    expect(dateKey("2026-10-09T16:30:00Z")).toBe("2026-10-10");
    expect(dateKey("2026-10-09T15:30:00Z")).toBe("2026-10-09");
  });

  it("passes date-only strings through", () => {
    expect(dateKey("2026-12-31")).toBe("2026-12-31");
  });

  it("gives today in Manila and a date input value", () => {
    expect(todayKey(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(toDateInputValue("2026-10-09T16:30:00Z")).toBe("2026-10-10");
    expect(toDateInputValue(null)).toBe("");
  });
});
