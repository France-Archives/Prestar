// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  acquireScrollLock,
  getScrollLockCount,
  resetScrollLock,
} from "./scrollLock";

describe("scrollLock helper", () => {
  beforeEach(() => {
    resetScrollLock();
    document.body.style.overflow = "";
    document.body.style.paddingRight = "";
  });

  it("locks twice, unlocks once (still locked), and unlocks again (restored)", () => {
    // Initial state
    expect(document.body.style.overflow).toBe("");
    expect(getScrollLockCount()).toBe(0);

    // Lock once
    const unlockFirst = acquireScrollLock();
    expect(document.body.style.overflow).toBe("hidden");
    expect(getScrollLockCount()).toBe(1);

    // Lock twice (e.g. nested or sequential modal)
    const unlockSecond = acquireScrollLock();
    expect(document.body.style.overflow).toBe("hidden");
    expect(getScrollLockCount()).toBe(2);

    // Unlock once (e.g. inner confirm modal closes) -> still locked
    unlockSecond();
    expect(document.body.style.overflow).toBe("hidden");
    expect(getScrollLockCount()).toBe(1);

    // Unlock again (e.g. outer modal closes) -> restored
    unlockFirst();
    expect(document.body.style.overflow).toBe("");
    expect(getScrollLockCount()).toBe(0);
  });
});
