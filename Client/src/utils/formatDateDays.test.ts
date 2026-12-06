import { describe, expect, it } from "vitest";

import { addDaysIso, calendarDaysBetween, daysUntil, isPast, overdueDays, relativeDays } from "@/utils/formatDate";

const now = new Date("2026-10-10T04:00:00Z"); // Oct 10, noon in Manila

describe("calendarDaysBetween", () => {
  it("counts Manila calendar days, not 24-hour blocks", () => {
    // 23:00 and 01:00 next day in Manila are one calendar day apart
    expect(calendarDaysBetween("2026-10-10T15:00:00Z", "2026-10-10T17:00:00Z")).toBe(1);
    expect(calendarDaysBetween("2026-10-12", "2026-10-10")).toBe(-2);
  });
});

describe("overdueDays and daysUntil", () => {
  it("is 0 before the due date and counts days after it", () => {
    expect(overdueDays("2026-10-12", now)).toBe(0);
    expect(overdueDays("2026-10-07", now)).toBe(3);
  });

  it("counts down to a deadline", () => {
    expect(daysUntil("2026-10-13T04:00:00Z", now)).toBe(3);
    expect(daysUntil("2026-10-09T04:00:00Z", now)).toBe(-1);
  });
});

describe("relativeDays", () => {
  it("reads naturally around today", () => {
    expect(relativeDays("2026-10-10", now)).toBe("today");
    expect(relativeDays("2026-10-11", now)).toBe("tomorrow");
    expect(relativeDays("2026-10-09", now)).toBe("yesterday");
    expect(relativeDays("2026-10-14", now)).toBe("in 4 days");
    expect(relativeDays("2026-10-05", now)).toBe("5 days ago");
    expect(relativeDays(null, now)).toBe("—");
  });
});

describe("isPast and addDaysIso", () => {
  it("compares with now", () => {
    expect(isPast("2026-10-10T03:59:59Z", now)).toBe(true);
    expect(isPast("2026-10-10T04:00:01Z", now)).toBe(false);
    expect(isPast(null, now)).toBe(false);
  });

  it("adds whole 24-hour days", () => {
    expect(addDaysIso("2026-10-10T04:00:00Z", 7)).toBe("2026-10-17T04:00:00.000Z");
  });
});
