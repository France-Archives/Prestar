import { describe, expect, it } from "vitest";

import {
  isUuid,
  validateEmail,
  validateName,
  validateRequired,
  validateStudentNumber,
  validateWmsuEmail,
  validateYearLevel,
} from "@/utils/validators";

describe("email validators", () => {
  it("needs a valid email", () => {
    expect(validateEmail("")).toBe("Email is required.");
    expect(validateEmail("nope")).toBe("Enter a valid email address.");
    expect(validateEmail(" a@b.co ")).toBeNull();
  });

  it("needs a WMSU email for students", () => {
    expect(validateWmsuEmail("ty2025@wmsu.edu.ph")).toBeNull();
    expect(validateWmsuEmail("TY2025@WMSU.EDU.PH")).toBeNull();
    expect(validateWmsuEmail("me@gmail.com")).toBe("Use your WMSU email address ending in @wmsu.edu.ph.");
  });
});

describe("text validators", () => {
  it("requires a value within the length limit", () => {
    expect(validateRequired("  ", "Title")).toBe("Title is required.");
    expect(validateRequired("abcd", "Title", 3)).toBe("Title must be 3 characters or fewer.");
    expect(validateRequired("abc", "Title", 3)).toBeNull();
  });

  it("allows letters, spaces, dots, dashes and apostrophes in names", () => {
    expect(validateName("Ma. Clara O'Neil-Santos", "First name")).toBeNull();
    expect(validateName("Peña", "Last name")).toBeNull();
    expect(validateName("R2D2", "First name")).toBe("First name may contain letters only.");
    expect(validateName("", "Middle name", false)).toBeNull();
    expect(validateName("", "First name")).toBe("First name is required.");
  });

  it("checks student numbers and year levels", () => {
    expect(validateStudentNumber("2025-00691")).toBeNull();
    expect(validateStudentNumber("2025 00691")).toBe("Use letters, numbers and dashes only.");
    expect(validateYearLevel("")).toBeNull();
    expect(validateYearLevel("4")).toBeNull();
    expect(validateYearLevel("0")).toBe("Year level must be 1 to 10.");
    expect(validateYearLevel("2.5")).toBe("Year level must be 1 to 10.");
  });

  it("recognises UUIDs", () => {
    expect(isUuid("3f2504e0-4f89-11d3-9a0c-0305e82c3301")).toBe(true);
    expect(isUuid("123")).toBe(false);
  });
});
