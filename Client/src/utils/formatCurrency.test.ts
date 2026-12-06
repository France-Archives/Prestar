import { describe, expect, it } from "vitest";

import { formatPeso, roundMoney } from "@/utils/formatCurrency";

describe("formatPeso", () => {
  it("shows pesos with two decimals and a thousands separator", () => {
    expect(formatPeso(1200)).toBe("₱1,200.00");
    expect(formatPeso(0)).toBe("₱0.00");
  });

  it("shows a dash when there is no amount", () => {
    expect(formatPeso(null)).toBe("—");
    expect(formatPeso(undefined)).toBe("—");
    expect(formatPeso(Number.NaN)).toBe("—");
  });
});

describe("roundMoney", () => {
  it("rounds to centavos", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  });
});
