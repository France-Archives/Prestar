import { describe, expect, it } from "vitest";
import type { SessionUser, UserRole } from "@/types";
import { ROUTES } from "@/app/routeConfig";
import { getNavSections } from "@/app/navConfig";
import { can } from "./permissions";

function sessionUser(role: UserRole): SessionUser {
  return {
    id: "user-1",
    email: "user@example.test",
    role,
    accountStatus: "ACTIVE",
    emailVerifiedAt: null,
    emailVerified: false,
    displayName: "Test User",
    student: null,
    librarian: null,
  };
}

function navPaths(role: UserRole): string[] {
  return getNavSections(sessionUser(role)).flatMap((section) => section.items.map((item) => item.to));
}

describe("staff access and navigation", () => {
  it("grants Librarians all staff capabilities without a permissions field, but blocks admin capabilities", () => {
    const librarian = sessionUser("LIBRARIAN");
    // Staff capabilities
    expect(can(librarian, "STAFF_AREA")).toBe(true);
    expect(can(librarian, "COR_REVIEW")).toBe(true);
    expect(can(librarian, "CATALOG_MANAGE")).toBe(true);
    expect(can(librarian, "FINE_MANAGE")).toBe(true);
    expect(navPaths("LIBRARIAN")).toEqual([
      ROUTES.staff.dashboard,
      ROUTES.staff.requests,
      ROUTES.staff.returns,
      ROUTES.staff.fines,
      ROUTES.staff.corReview,
      ROUTES.staff.books,
    ]);

    // Admin and student capabilities
    expect(can(librarian, "ADMIN_AREA")).toBe(false);
    expect(can(librarian, "MANAGE_LIBRARIANS")).toBe(false);
    expect(can(librarian, "FINE_WAIVE")).toBe(false);
    expect(can(librarian, "STUDENT_AREA")).toBe(false);
  });

  describe("student navigation", () => {
    it("places Fines after Registration (COR) and does not include Profile or Notifications in sidebar items", () => {
      const sections = getNavSections(sessionUser("STUDENT"));
      const account = sections.find((section) => section.id === "student-account");
      const items = account?.items ?? [];

      expect(items.map((item) => item.label)).toEqual([
        "Registration (COR)",
        "Fines",
      ]);
      expect(items[1]?.to).toBe(ROUTES.student.penalties);
      expect(items[1]?.capability).toBe("STUDENT_AREA");
      expect(items.map((item) => item.label)).not.toContain("Notifications");
      expect(items.map((item) => item.label)).not.toContain("Profile");
      expect(navPaths("LIBRARIAN")).not.toContain(ROUTES.student.penalties);
      expect(navPaths("ADMIN")).not.toContain(ROUTES.student.penalties);
    });
  });

  it("keeps Admin navigation and staff access while avoiding duplicate COR and book links", () => {
    const paths = navPaths("ADMIN");
    const sections = getNavSections(sessionUser("ADMIN"));
    const firstItem = sections[0]?.items[0];
    expect(can(sessionUser("ADMIN"), "COR_REVIEW")).toBe(true);
    expect(paths).toContain(ROUTES.staff.corReview);
    expect(paths).toContain(ROUTES.staff.books);
    expect(paths).not.toContain(ROUTES.admin.cor);
    expect(paths).not.toContain(ROUTES.admin.books);
    expect(firstItem).toMatchObject({ label: "Dashboard", to: ROUTES.admin.dashboard });
    expect(paths.filter((path) => path === ROUTES.admin.dashboard)).toHaveLength(1);
    expect(paths).not.toContain(ROUTES.staff.dashboard);
    expect(paths.filter((path) => path === ROUTES.staff.fines)).toHaveLength(1);
    expect(paths).not.toContain(ROUTES.admin.fines);
    expect(paths).not.toContain(ROUTES.admin.payments);
    expect(sections.flatMap((section) => section.items.map((item) => item.label))).not.toContain("Admin dashboard");
  });

  it("keeps the Librarian dashboard as the first navigation item", () => {
    const firstItem = getNavSections(sessionUser("LIBRARIAN"))[0]?.items[0];
    expect(firstItem).toMatchObject({ label: "Dashboard", to: ROUTES.staff.dashboard });
  });

  it("omits the removed pages from Admin and Librarian navigation", () => {
    for (const role of ["LIBRARIAN", "ADMIN"] as const) {
      const items = getNavSections(sessionUser(role)).flatMap((section) => section.items);
      expect(items.map((item) => item.label)).not.toContain("Check Penalties");
      expect(items.map((item) => item.label)).not.toContain("Borrowing policies");
      expect(items.map((item) => item.to)).not.toContain("/staff/penalty-check");
      expect(items.map((item) => item.to)).not.toContain("/admin/policies");
    }
  });

  it("does not grant Students access to the staff area", () => {
    expect(can(sessionUser("STUDENT"), "STAFF_AREA")).toBe(false);
    expect(navPaths("STUDENT")).not.toContain(ROUTES.staff.dashboard);
    expect(navPaths("STUDENT")).not.toContain(ROUTES.staff.corReview);
  });
});

describe("database permissions (RBAC)", () => {
  it("uses /me permissions for feature capabilities and account type for areas", () => {
    const circulation = { ...sessionUser("LIBRARIAN"), permissions: ["CIRCULATION", "COR_REVIEW", "FINE_PAYMENT", "SHELF_MANAGE"] as const };
    const user = { ...circulation, permissions: [...circulation.permissions] };
    expect(can(user, "STAFF_AREA")).toBe(true);
    expect(can(user, "FINE_MANAGE")).toBe(true);
    expect(can(user, "SHELF_MANAGE")).toBe(true);
    expect(can(user, "CATALOG_MANAGE")).toBe(false);
    expect(can(user, "FINE_WAIVE")).toBe(false);
    expect(can(user, "ADMIN_AREA")).toBe(false);
  });

  it("lets an admin with ROLE_MANAGE manage roles but not one whose roles lack it", () => {
    expect(can({ ...sessionUser("ADMIN"), permissions: ["ROLE_MANAGE"] }, "ROLE_MANAGE")).toBe(true);
    expect(can({ ...sessionUser("ADMIN"), permissions: ["REPORTS_VIEW"] }, "ROLE_MANAGE")).toBe(false);
    expect(can({ ...sessionUser("ADMIN"), permissions: [] }, "ADMIN_AREA")).toBe(true);
  });
});
