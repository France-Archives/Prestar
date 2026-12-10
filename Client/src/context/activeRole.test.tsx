// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({ getCurrentUser: vi.fn(), getMyInterests: vi.fn(), login: vi.fn(), logout: vi.fn(), updateMyInterests: vi.fn() }));
vi.mock("@/services/authService", () => svc);
vi.mock("@/features/books/catalogSnapshot", () => ({ clearBookCatalogSnapshot: vi.fn() }));
vi.mock("@/components/profile/ProfileAvatar", () => ({ default: () => null }));

import { AuthProvider } from "./AuthContext";
import UserMenu from "@/components/navigation/UserMenu";
import { useAuth } from "@/hooks/useAuth";
import { homePathFor } from "@/app/routeConfig";

const person = (accountTypes: string[], role = "STUDENT") => ({
  id: "5", email: "a@wmsu.edu.ph", role, accountStatus: "ACTIVE", emailVerified: true, emailVerifiedAt: null,
  displayName: "Ada", student: null, librarian: null, accountTypes,
});

function Where() {
  const { user } = useAuth();
  return <p data-testid="home">{user ? homePathFor(user) : "none"}</p>;
}
const open = async (types: string[], role = "STUDENT") => {
  svc.getCurrentUser.mockResolvedValue(person(types, role));
  render(
    <MemoryRouter initialEntries={["/x"]}>
      <AuthProvider>
        <Where />
        <UserMenu />
        <Routes><Route path="*" element={<p data-testid="path">here</p>} /></Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  const trigger = await screen.findByRole("button", { name: "Open profile" });
  await userEvent.click(trigger);
};

describe("active role and Switch role", () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values(svc).forEach((f) => f.mockReset());
    svc.getMyInterests.mockResolvedValue([]);
  });

  it("shows no Switch row with one account type, but offers Apply as librarian to students", async () => {
    await open(["STUDENT"]);
    expect(screen.queryByRole("menuitem", { name: /Switch to/ })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /Apply as librarian/ })).toBeTruthy();
  });

  it("shows Switch only with 2+ types, hides Apply, and switching changes the home path", async () => {
    await open(["STUDENT", "LIBRARIAN"]);
    expect(screen.queryByRole("menuitem", { name: /Apply as librarian/ })).toBeNull();
    expect(screen.getByTestId("home").textContent).toBe("/app/dashboard");
    await userEvent.click(screen.getByRole("menuitem", { name: /Switch to librarian view/ }));
    // Asked first: nothing changes until the switch is confirmed.
    const ask = await screen.findByRole("dialog", { name: "Switch to librarian view?" });
    expect(screen.getByTestId("home").textContent).toBe("/app/dashboard");
    await userEvent.click(within(ask).getByRole("button", { name: "Switch" }));
    await waitFor(() => expect(screen.getByTestId("home").textContent).toBe("/staff/dashboard"));
    expect(localStorage.getItem("prestar.activeRole.5")).toBe("LIBRARIAN");
  });

  it("cancelling the switch keeps the current view", async () => {
    await open(["STUDENT", "LIBRARIAN"]);
    await userEvent.click(screen.getByRole("menuitem", { name: /Switch to librarian view/ }));
    const ask = await screen.findByRole("dialog", { name: "Switch to librarian view?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Switch to librarian view?" })).toBeNull());
    expect(screen.getByTestId("home").textContent).toBe("/app/dashboard");
    expect(localStorage.getItem("prestar.activeRole.5")).toBeNull();
  });

  it("uses the stored role when the account holds it", async () => {
    localStorage.setItem("prestar.activeRole.5", "LIBRARIAN");
    await open(["STUDENT", "LIBRARIAN"]);
    await waitFor(() => expect(screen.getByTestId("home").textContent).toBe("/staff/dashboard"));
  });

  it("ignores a stored role the account no longer holds", async () => {
    localStorage.setItem("prestar.activeRole.5", "ADMIN");
    await open(["STUDENT"]);
    expect(screen.getByTestId("home").textContent).toBe("/app/dashboard");
  });
});
