// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  getMyPenalties: vi.fn(),
  logout: vi.fn(),
  currentUser: {
    id: "student-1",
    email: "student@example.test",
    role: "STUDENT" as "STUDENT" | "LIBRARIAN" | "ADMIN",
    accountStatus: "ACTIVE",
    emailVerifiedAt: null,
    emailVerified: true,
    displayName: "Test Student",
    student: null,
    librarian: null,
  },
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: mocks.currentUser,
    logout: mocks.logout,
  }),
}));
vi.mock("@/services/finesService", () => ({ getMyPenalties: mocks.getMyPenalties }));

import Sidebar from "./Sidebar";

function renderSidebar() {
  return render(
    <MemoryRouter>
      <Sidebar collapsed={false} drawerOpen isDesktop={false} onCloseDrawer={vi.fn()} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("student navigation and fines badge", () => {
  it("shows the unpaid penalty count when the outstanding balance is positive", async () => {
    mocks.getMyPenalties.mockResolvedValue({
      fines: [{ balance: 100 }, { balance: 50 }, { balance: 0 }],
      totalBalance: 150,
      message: "Cash only.",
    });
    renderSidebar();

    expect(await screen.findByLabelText("2 unpaid penalties")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Fines/ })).toBeTruthy();
  });

  it("does not show a badge when there is no outstanding balance", async () => {
    mocks.getMyPenalties.mockResolvedValue({ fines: [], totalBalance: 0, message: "Cash only." });
    renderSidebar();

    await waitFor(() => expect(mocks.getMyPenalties).toHaveBeenCalledOnce());
    expect(screen.queryByLabelText(/unpaid penalties/)).toBeNull();
    expect(screen.getByRole("link", { name: "Fines" })).toBeTruthy();
  });

  it("renders exactly the 5 student navigation items and no Notifications or Profile", async () => {
    mocks.getMyPenalties.mockResolvedValue({ fines: [], totalBalance: 0, message: "Cash only." });
    renderSidebar();

    await waitFor(() => expect(mocks.getMyPenalties).toHaveBeenCalledOnce());
    const links = screen.getAllByRole("link");
    const labels = links.map((l) => l.textContent?.trim()).filter(Boolean);

    expect(labels).toEqual([
      "Dashboard",
      "Find books",
      "My books",
      "Registration (COR)",
      "Fines",
    ]);
    expect(screen.queryByRole("link", { name: /Notification/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Profile/i })).toBeNull();
  });
});

describe("staff and admin navigation", () => {
  it("renders exactly the 6 navigation items for Librarian and no Notifications or Profile", () => {
    mocks.currentUser = {
      id: "librarian-1",
      email: "librarian@example.test",
      role: "LIBRARIAN",
      accountStatus: "ACTIVE",
      emailVerifiedAt: null,
      emailVerified: true,
      displayName: "Test Librarian",
      student: null,
      librarian: null,
    };
    renderSidebar();

    const links = screen.getAllByRole("link");
    const labels = links.map((l) => l.textContent?.trim()).filter(Boolean);

    expect(labels).toEqual([
      "Dashboard",
      "Requests",
      "Loans and returns",
      "Fines and payments",
      "Registration review",
      "Books",
    ]);
    expect(screen.queryByRole("link", { name: /Notification/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Profile/i })).toBeNull();
  });

  it("renders admin navigation with Library work and no duplicate fines or payments", () => {
    mocks.currentUser = {
      id: "admin-1",
      email: "admin@example.test",
      role: "ADMIN",
      accountStatus: "ACTIVE",
      emailVerifiedAt: null,
      emailVerified: true,
      displayName: "Test Admin",
      student: null,
      librarian: null,
    };
    renderSidebar();

    const links = screen.getAllByRole("link");
    const labels = links.map((l) => l.textContent?.trim()).filter(Boolean);

    expect(labels).toEqual([
      "Dashboard",
      "Requests",
      "Loans and returns",
      "Fines and payments",
      "Registration review",
      "Books",
      "Circulation overview",
      "Reports",
      "Audit logs",
      "Users",
      "Create admin",
      "Librarians",
      "Librarian applications",
      "Roles",
      "Academic terms",
      "System settings",
      "Notifications management",
    ]);
    expect(labels.filter((l) => l === "Fines and payments")).toHaveLength(1);
    expect(labels.filter((l) => l === "Fines")).toHaveLength(0);
    expect(labels.filter((l) => l === "Payments")).toHaveLength(0);
  });
});


