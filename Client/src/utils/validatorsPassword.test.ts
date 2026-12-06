import { describe, expect, it } from "vitest";

import {
  passwordScore,
  validateCorFile,
  validateDateRange,
  validateDuration,
  validateInterestSelection,
  validatePassword,
  validatePasswordMatch,
  validatePositiveAmount,
} from "@/utils/validators";

describe("password rules", () => {
  it("needs 8+ characters with a letter and a number, up to 72 bytes", () => {
    expect(validatePassword("")).toBe("Password is required.");
    expect(validatePassword("abcdefgh")).toBe("Use 8+ characters with a letter and a number.");
    expect(validatePassword("abcdefg1")).toBeNull();
    expect(validatePassword("a1".repeat(37))).toBe("Password must not exceed 72 bytes.");
  });

  it("scores strength from 0 to 4", () => {
    expect(passwordScore("")).toBe(0);
    expect(passwordScore("abcdefg1")).toBe(3);
    expect(passwordScore("Abcdefg1")).toBe(4);
    expect(passwordScore("Abcdefgh1!xyz")).toBe(4);
  });

  it("needs the confirmation to match", () => {
    expect(validatePasswordMatch("a", "b")).toBe("Passwords do not match.");
    expect(validatePasswordMatch("a", "a")).toBeNull();
  });
});

describe("COR file", () => {
  const img = { name: "cor.jpg", size: 1024, type: "image/jpeg" };

  it("accepts a small JPG, PNG or WebP photo", () => {
    expect(validateCorFile(img)).toBeNull();
    expect(validateCorFile({ ...img, name: "cor.WEBP", type: "image/webp" })).toBeNull();
  });

  it("refuses a missing file, a PDF, other types and files over 10 MB", () => {
    expect(validateCorFile(null)).toBe("Take a photo or choose an image.");
    expect(validateCorFile({ ...img, name: "cor.pdf", type: "application/pdf" })).toMatch(/PDF files are not accepted/);
    expect(validateCorFile({ ...img, name: "cor.gif", type: "image/gif" })).toBe("Only JPG, PNG or WebP images are allowed.");
    expect(validateCorFile({ ...img, size: 11 * 1024 * 1024 })).toBe("File must be 10 MB or smaller.");
  });
});

describe("other form rules", () => {
  it("allows only the set loan durations", () => {
    expect(validateDuration(7)).toBeNull();
    expect(validateDuration(5)).toBe("Choose 3, 7, 14, 21, 30 or 60 days.");
  });

  it("needs at least one distinct interest", () => {
    expect(validateInterestSelection([])).toBe("Choose at least one interest.");
    expect(validateInterestSelection(["a", "a"])).toBe("Choose different interests.");
    expect(validateInterestSelection(["a", "b"])).toBeNull();
  });

  it("needs the end date after the start date", () => {
    expect(validateDateRange("2026-10-10", "2026-10-10")).toBe("End date must be after the start date.");
    expect(validateDateRange("2026-10-10", "2026-10-11")).toBeNull();
    expect(validateDateRange("", "2026-10-11")).toBeNull();
  });

  it("needs a positive amount within the balance", () => {
    expect(validatePositiveAmount("0")).toBe("Enter an amount greater than 0.");
    expect(validatePositiveAmount("abc")).toBe("Enter an amount greater than 0.");
    expect(validatePositiveAmount("150", 100)).toBe("Amount cannot be more than the balance.");
    expect(validatePositiveAmount("100", 100)).toBeNull();
  });
});
