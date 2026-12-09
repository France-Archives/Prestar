// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({ getCurrentUser: vi.fn(), getMyInterests: vi.fn(), login: vi.fn(), logout: vi.fn(), updateMyInterests: vi.fn() }));
vi.mock("@/services/authService", () => svc);
vi.mock("@/features/books/catalogSnapshot", () => ({ clearBookCatalogSnapshot: vi.fn() }));

import { AuthProvider } from "@/context/AuthContext";
import { RequireCapability } from "./guards";
import { can } from "@/utils/permissions";
import type { SessionUser } from "@/types";

const person = (accountTypes: string[]) => ({
  id: "7", email: "b@wmsu.edu.ph", role: "STUDENT", accountStatus: "ACTIVE", emailVerified: true, emailVerifiedAt: null,
  displayName: "Bea", student: null, librarian: null, accountTypes, permissions: ["STUDENT_SELF", "CATALOG_MANAGE"],
});

const openStudentPage = async (types: string[]) => {
  svc.getCurrentUser.mockResolvedValue(person(types));
  render(
    <MemoryRouter initialEntries={["/app/x"]}>
      <AuthProvider>
        <Routes>
          <Route element={<RequireCapability capability="STUDENT_AREA" />}>
            <Route path="/app/x" element={<p>student page</p>} />
          </Route>
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
};

describe("a page of another held role", () => {
  beforeEach(() => { localStorage.clear(); svc.getMyInterests.mockResolvedValue([]); });

  it("offers Switch to student view from librarian view, and switching opens the page", async () => {
    localStorage.setItem("prestar.activeRole.7", "LIBRARIAN");
    await openStudentPage(["STUDENT", "LIBRARIAN"]);
    await userEvent.click(await screen.findByRole("button", { name: "Switch to student view" }));
    expect(await screen.findByText("student page")).toBeTruthy();
  });

  it("offers no switch when the account holds no role that can open it", async () => {
    localStorage.setItem("prestar.activeRole.7", "LIBRARIAN");
    svc.getCurrentUser.mockResolvedValue({ ...person(["LIBRARIAN"]), role: "LIBRARIAN" });
    render(
      <MemoryRouter initialEntries={["/app/x"]}>
        <AuthProvider>
          <Routes>
            <Route element={<RequireCapability capability="STUDENT_AREA" />}>
              <Route path="/app/x" element={<p>student page</p>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("You do not have access to this page")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Switch to/ })).toBeNull();
  });

  it("keeps student view student-only even with staff permissions", () => {
    const u = person(["STUDENT", "LIBRARIAN"]) as unknown as SessionUser;
    expect(can(u, "CATALOG_MANAGE")).toBe(false);
    expect(can({ ...u, role: "LIBRARIAN" }, "CATALOG_MANAGE")).toBe(true);
  });
});
