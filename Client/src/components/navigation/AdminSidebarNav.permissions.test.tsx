// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SessionUser } from "@/types";
import { adminRoutes, staffRoutes } from "@/app/router";
import { can } from "@/utils/permissions";

vi.mock("@/services/reportsService", () => ({
  getStaffDashboardAnalytics: vi.fn().mockResolvedValue({ queues: {} }),
  getStudentDashboard: vi.fn().mockResolvedValue({ activeLoans: [], pickupWaiting: [], cor: { status: "APPROVED" } }),
}));

import AdminSidebarNav from "./AdminSidebarNav";

const CIRCULATION = ["CIRCULATION", "COR_REVIEW", "FINE_PAYMENT", "SHELF_MANAGE"];
const FULL = [...CIRCULATION, "CATALOG_MANAGE"];
const ADMIN_ALL = [...FULL, "USER_MANAGE", "ROLE_MANAGE", "SETTINGS_MANAGE", "FINE_WAIVE", "REPORTS_VIEW", "AUDIT_VIEW", "TERM_MANAGE", "NOTIFY_BROADCAST"];

function renderNav(role: string, permissions: string[]) {
  const user = { id: "u1", role, permissions } as unknown as SessionUser;
  return render(
    <MemoryRouter>
      <AdminSidebarNav user={user} collapsed={false} isDesktop onCloseDrawer={vi.fn()} tipHandlers={() => ({ onMouseEnter() {}, onFocus() {}, onMouseLeave() {}, onBlur() {} })} />
    </MemoryRouter>,
  );
}
const has = (name: string) => screen.queryByRole("link", { name, hidden: true }) !== null;
const hasGroup = (name: string) => screen.queryByRole("button", { name }) !== null;

afterEach(cleanup);

/** Capability the router demands for a path (the gated() wrapper's element prop). */
function routeCapability(routes: typeof adminRoutes, path: string) {
  const parent = routes.find((r) => r.children?.some((c) => c.path === path));
  return (parent?.element as { props: { capability: never } } | undefined)?.props.capability;
}

describe("sidebar follows permissions", () => {
  it("circulation librarian sees circulation, fines, registration review and shelves, not catalog management", () => {
    renderNav("LIBRARIAN", CIRCULATION);
    for (const n of ["Requests", "Loans and returns", "Fines", "Record payment", "Registration review", "Shelf locations", "Shelves"]) expect(has(n), n).toBe(true);
    expect(has("Damaged and lost")).toBe(false);
  });

  it("full librarian also sees catalog items", () => {
    renderNav("LIBRARIAN", FULL);
    for (const n of ["All books", "Categories", "Authors", "Damaged and lost", "Shelf locations", "Shelves"]) expect(has(n), n).toBe(true);
  });

  it("librarian without SHELF_MANAGE has neither Shelf locations nor Shelves", () => {
    renderNav("LIBRARIAN", FULL.filter((p) => p !== "SHELF_MANAGE"));
    expect(has("Shelves")).toBe(false);
    expect(has("Shelf locations")).toBe(false);
  });

  it("librarian without COR_REVIEW has no registration review", () => {
    renderNav("LIBRARIAN", CIRCULATION.filter((p) => p !== "COR_REVIEW"));
    expect(has("Registration review")).toBe(false);
  });

  it("librarian without FINE_PAYMENT has no record payment, and the empty Fines group is hidden", () => {
    renderNav("LIBRARIAN", CIRCULATION.filter((p) => p !== "FINE_PAYMENT"));
    expect(has("Record payment")).toBe(false);
    expect(hasGroup("Fines and payments")).toBe(false);
    expect(hasGroup("Circulation")).toBe(true);
  });

  it("admin with all permissions sees every admin item", () => {
    renderNav("ADMIN", ADMIN_ALL);
    for (const n of ["Overview", "Requests", "Ready for pickup", "Loans and returns", "Renewals", "Waiting list", "Fines", "Record payment", "All books", "Categories", "Authors", "Shelf locations", "Shelves", "Damaged and lost", "Users", "Registration review", "Librarians", "Librarian applications", "Create admin", "Roles", "Reports", "Audit logs", "Academic terms", "Settings", "Notifications"]) {
      expect(has(n), n).toBe(true);
    }
  });

  it("admin without ROLE_MANAGE and USER_MANAGE loses Roles, Librarians, applications and Users", () => {
    renderNav("ADMIN", ADMIN_ALL.filter((p) => p !== "ROLE_MANAGE" && p !== "USER_MANAGE"));
    for (const n of ["Roles", "Librarians", "Librarian applications"]) expect(has(n), n).toBe(false);
    expect(has("Users")).toBe(false);
    expect(has("Reports")).toBe(true);
  });

  it("student menu is unchanged", () => {
    renderNav("STUDENT", ["CATALOG_MANAGE", "COR_REVIEW"]);
    for (const n of ["Active loans", "Requests", "Waiting list", "Renewals", "History", "Find books", "Registration (COR)"]) expect(has(n), n).toBe(true);
    expect(has("Registration review")).toBe(false);
    expect(has("All books")).toBe(false);
  });

  it("custom librarian role without CIRCULATION hides circulation items", () => {
    renderNav("LIBRARIAN", FULL.filter((p) => p !== "CIRCULATION"));
    for (const n of ["Requests", "Ready for pickup", "Loans and returns", "Renewals", "Waiting list"]) expect(has(n), n).toBe(false);
    expect(hasGroup("Circulation")).toBe(false);
    expect(has("Fines")).toBe(true);
  });

  it("circulation librarian sees All books, Categories and Authors", () => {
    renderNav("LIBRARIAN", CIRCULATION);
    for (const n of ["All books", "Categories", "Authors"]) expect(has(n), n).toBe(true);
    expect(has("Damaged and lost")).toBe(false);
  });

  it("admin without REPORTS_VIEW, AUDIT_VIEW and TERM_MANAGE hides those items and the routes refuse them", () => {
    const perms = ADMIN_ALL.filter((p) => !["REPORTS_VIEW", "AUDIT_VIEW", "TERM_MANAGE"].includes(p));
    renderNav("ADMIN", perms);
    for (const n of ["Overview", "Reports", "Audit logs", "Academic terms"]) expect(has(n), n).toBe(false);
    expect(has("Settings")).toBe(true);
    const admin = { id: "a", role: "ADMIN", permissions: perms } as unknown as SessionUser;
    for (const [path, cap] of [["reports", "REPORTS_VIEW"], ["circulation", "REPORTS_VIEW"], ["audit-logs", "AUDIT_VIEW"], ["terms", "TERM_MANAGE"]]) {
      expect(routeCapability(adminRoutes, path), path).toBe(cap);
      expect(can(admin, cap as never), path).toBe(false);
    }
  });

  it("circulation routes need CIRCULATION", () => {
    for (const p of ["requests", "returns"]) expect(routeCapability(staffRoutes, p), p).toBe("CIRCULATION");
  });

  it("users without a permissions list keep the old role defaults", () => {
    expect(can({ id: "l", role: "LIBRARIAN" } as unknown as SessionUser, "CIRCULATION")).toBe(true);
    expect(can({ id: "a", role: "ADMIN" } as unknown as SessionUser, "AUDIT_VIEW")).toBe(true);
    expect(can({ id: "l", role: "LIBRARIAN" } as unknown as SessionUser, "AUDIT_VIEW")).toBe(false);
  });
});
