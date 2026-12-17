// @vitest-environment jsdom
import { useState, type ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Interest } from "@/types";

const mocks = await vi.hoisted(async () => ({
  getStudentDashboard: vi.fn(),
  getRecommendedBooks: vi.fn(),
  ctx: (await import("react")).createContext<Record<string, unknown>>({}),
}));

vi.mock("@/hooks/useAuth", async () => {
  const react = await import("react");
  return { useAuth: () => react.useContext(mocks.ctx) };
});
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn() }) }));
vi.mock("@/services/authService", () => ({
  listInterestOptions: vi.fn().mockResolvedValue([{ id: "2", categoryId: 2, name: "Science" }]),
}));
vi.mock("@/services/reportsService", () => ({ getStudentDashboard: mocks.getStudentDashboard }));
vi.mock("@/services/borrowingService", () => ({ listMyBorrowingRequests: vi.fn().mockResolvedValue([]) }));
vi.mock("@/services/booksService", () => ({
  listBooks: vi.fn().mockResolvedValue({ data: [] }),
  getRecommendedBooks: mocks.getRecommendedBooks,
}));
vi.mock("@/features/books/components/BookGrid", () => ({
  default: ({ books }: { books: { id: string; title: string }[] }) => <ul>{books.map((b) => <li key={b.id}>{b.title}</li>)}</ul>,
  fillShelfToTarget: (books: unknown[]) => books,
  fillShelfToCompleteRows: (books: unknown[]) => books,
}));

import StudentDashboardPage from "./StudentDashboardPage";
import StudentInterestsPrompt from "../components/StudentInterestsPrompt";

const book = (id: string, title: string) => ({ id, title });
const dashboard = (recommended: unknown) => ({
  accountStatus: "ACTIVE",
  cor: { status: "APPROVED" },
  activeLoans: [],
  reservations: [],
  mostBorrowed: [],
  recommended,
});

// Stand-in for AuthProvider: updateInterests stores the new interests like the real one does.
function Harness({ children }: { children: ReactNode }) {
  const [interests, setInterests] = useState<Interest[]>([]);
  const value = {
    user: { role: "STUDENT", displayName: "Ana Cruz" },
    interests,
    interestsStatus: "loaded",
    interestsError: null,
    refreshInterests: vi.fn(),
    updateInterests: async (r: { interestIds: string[] }) => {
      const next = r.interestIds.map((id) => ({ id, name: "Science" }));
      setInterests(next);
      return next;
    },
  };
  return <mocks.ctx.Provider value={value}>{children}</mocks.ctx.Provider>;
}

async function saveFirstInterests() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Science" }));
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

function renderDashboard() {
  render(
    <MemoryRouter>
      <Harness>
        <StudentInterestsPrompt />
        <StudentDashboardPage />
      </Harness>
    </MemoryRouter>,
  );
}

vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });

describe("StudentDashboardPage recommended shelf after first-login interests", () => {
  beforeEach(() => {
    mocks.getStudentDashboard.mockReset();
    mocks.getRecommendedBooks.mockReset().mockResolvedValue([book("9", "Popular Fallback")]);
  });

  it("requests recommendations again after saving and shows the new books without a reload", async () => {
    mocks.getStudentDashboard
      .mockResolvedValueOnce(dashboard([book("1", "Old Book")]))
      .mockResolvedValue(dashboard([book("2", "Science Book")]));
    renderDashboard();
    expect(await screen.findByText("Old Book")).toBeTruthy();

    await saveFirstInterests();

    expect(await screen.findByText("Science Book")).toBeTruthy();
    expect(screen.queryByText("Old Book")).toBeNull();
  });

  it("shows only the empty message, no fallback books, when interests match nothing", async () => {
    mocks.getStudentDashboard
      .mockResolvedValueOnce(dashboard([book("1", "Old Book")]))
      .mockResolvedValue(dashboard([]));
    renderDashboard();
    await screen.findByText("Old Book");

    await saveFirstInterests();

    expect(await screen.findByText(/No books match your interests yet/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Old Book")).toBeNull());
    expect(mocks.getRecommendedBooks).not.toHaveBeenCalled();
    expect(screen.queryByText("Popular Fallback")).toBeNull();
  });
});
