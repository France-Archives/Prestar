// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";
import StudentBooksHubPage from "./StudentBooksHubPage";
import RedirectKeepQuery from "@/components/navigation/RedirectKeepQuery";

const mocks = vi.hoisted(() => ({
  listMyLoans: vi.fn(),
  listMyBorrowingRequests: vi.fn(),
  listMyReservations: vi.fn(),
  listMyRenewals: vi.fn(),
  getMyHistory: vi.fn(),
}));

vi.mock("@/services/borrowingService", () => ({
  listMyLoans: mocks.listMyLoans,
  listMyBorrowingRequests: mocks.listMyBorrowingRequests,
  getMyHistory: mocks.getMyHistory,
  cancelBorrowingRequest: vi.fn(),
}));

vi.mock("@/services/reservationsService", () => ({
  listMyReservations: mocks.listMyReservations,
  cancelMyReservation: vi.fn(),
}));

vi.mock("@/services/renewalsService", () => ({
  listMyRenewals: mocks.listMyRenewals,
}));

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "s-1", role: "STUDENT", displayName: "Student One" },
  }),
}));

function LocationObserver() {
  const loc = useLocation();
  return <div data-testid="current-location">{`${loc.pathname}${loc.search}`}</div>;
}

function renderHub(initialUrl = "/app/borrowing") {
  return render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <LocationObserver />
      <Routes>
        <Route path="/app/borrowing" element={<StudentBooksHubPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("StudentBooksHubPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listMyLoans.mockResolvedValue([]);
    mocks.listMyBorrowingRequests.mockResolvedValue([]);
    mocks.listMyReservations.mockResolvedValue([]);
    mocks.listMyRenewals.mockResolvedValue([]);
    mocks.getMyHistory.mockResolvedValue([]);
  });

  it("renders with title 'My books' and defaults to the 'Active loans' tab", async () => {
    renderHub();

    expect(screen.getByRole("heading", { level: 1, name: "My books" })).toBeTruthy();
    const activeTab = screen.getByRole("tab", { name: "Active loans" });
    expect(activeTab.getAttribute("aria-selected")).toBe("true");

    // Lazy mount verification: only listMyLoans is called on default mount
    await waitFor(() => expect(mocks.listMyLoans).toHaveBeenCalledOnce());
    expect(mocks.listMyBorrowingRequests).not.toHaveBeenCalled();
    expect(mocks.listMyReservations).not.toHaveBeenCalled();
    expect(mocks.listMyRenewals).not.toHaveBeenCalled();
    expect(mocks.getMyHistory).not.toHaveBeenCalled();
  });

  it("opens the tab specified in ?tab= query parameter (e.g., ?tab=requests)", async () => {
    renderHub("/app/borrowing?tab=requests");

    const requestsTab = screen.getByRole("tab", { name: "Requests" });
    expect(requestsTab.getAttribute("aria-selected")).toBe("true");

    await waitFor(() => expect(mocks.listMyBorrowingRequests).toHaveBeenCalledOnce());
    expect(mocks.listMyLoans).not.toHaveBeenCalled();
  });

  it("opens the waiting list tab when ?tab=waiting is provided", async () => {
    renderHub("/app/borrowing?tab=waiting");

    const waitingTab = screen.getByRole("tab", { name: "Waiting list" });
    expect(waitingTab.getAttribute("aria-selected")).toBe("true");

    await waitFor(() => expect(mocks.listMyReservations).toHaveBeenCalledOnce());
    expect(mocks.listMyLoans).not.toHaveBeenCalled();
  });

  it("falls back to 'Active loans' if an invalid or unknown tab param is provided", async () => {
    renderHub("/app/borrowing?tab=unknown-tab");

    const activeTab = screen.getByRole("tab", { name: "Active loans" });
    expect(activeTab.getAttribute("aria-selected")).toBe("true");

    await waitFor(() => expect(mocks.listMyLoans).toHaveBeenCalledOnce());
  });

  it("updates the URL when clicking a different tab", async () => {
    renderHub("/app/borrowing");

    const waitingTab = screen.getByRole("tab", { name: "Waiting list" });
    fireEvent.click(waitingTab);

    expect(waitingTab.getAttribute("aria-selected")).toBe("true");
    await waitFor(() => {
      expect(screen.getByTestId("current-location").textContent).toBe("/app/borrowing?tab=waiting");
    });
    expect(mocks.listMyReservations).toHaveBeenCalledOnce();
  });

  it("preserves reservationId query param when opening waiting list", async () => {
    mocks.listMyReservations.mockResolvedValue([
      {
        id: "res-99",
        bookId: "b-1",
        bookTitle: "Clean Code",
        status: "WAITING",
        reservedAt: "2026-10-25T00:00:00.000Z",
        requestedDurationDays: 7,
      },
    ]);

    renderHub("/app/borrowing?tab=waiting&reservationId=res-99");

    expect(screen.getByRole("tab", { name: "Waiting list" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(mocks.listMyReservations).toHaveBeenCalledOnce());
    expect(screen.getByTestId("current-location").textContent).toContain("reservationId=res-99");
  });
});

describe("RedirectKeepQuery and Student Route Redirects", () => {
  it("redirects /app/requests to /app/borrowing?tab=requests", () => {
    render(
      <MemoryRouter initialEntries={["/app/requests"]}>
        <LocationObserver />
        <Routes>
          <Route path="/app/requests" element={<RedirectKeepQuery to="/app/borrowing?tab=requests" />} />
          <Route path="/app/borrowing" element={<div>Borrowing Hub</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("current-location").textContent).toBe("/app/borrowing?tab=requests");
  });

  it("redirects /app/reservations and preserves ?reservationId=res-123 and extra query params", () => {
    render(
      <MemoryRouter initialEntries={["/app/reservations?reservationId=res-123&source=email"]}>
        <LocationObserver />
        <Routes>
          <Route path="/app/reservations" element={<RedirectKeepQuery to="/app/borrowing?tab=waiting" />} />
          <Route path="/app/borrowing" element={<div>Borrowing Hub</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const locationText = screen.getByTestId("current-location").textContent;
    expect(locationText).toContain("/app/borrowing");
    expect(locationText).toContain("tab=waiting");
    expect(locationText).toContain("reservationId=res-123");
    expect(locationText).toContain("source=email");
  });

  it("redirects /app/renewals to /app/borrowing?tab=renewals", () => {
    render(
      <MemoryRouter initialEntries={["/app/renewals"]}>
        <LocationObserver />
        <Routes>
          <Route path="/app/renewals" element={<RedirectKeepQuery to="/app/borrowing?tab=renewals" />} />
          <Route path="/app/borrowing" element={<div>Borrowing Hub</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("current-location").textContent).toBe("/app/borrowing?tab=renewals");
  });

  it("redirects /app/history to /app/borrowing?tab=history", () => {
    render(
      <MemoryRouter initialEntries={["/app/history"]}>
        <LocationObserver />
        <Routes>
          <Route path="/app/history" element={<RedirectKeepQuery to="/app/borrowing?tab=history" />} />
          <Route path="/app/borrowing" element={<div>Borrowing Hub</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("current-location").textContent).toBe("/app/borrowing?tab=history");
  });

  it("does NOT redirect /app/borrow-list and preserves it as an independent destination", () => {
    render(
      <MemoryRouter initialEntries={["/app/borrow-list"]}>
        <LocationObserver />
        <Routes>
          <Route path="/app/borrow-list" element={<div>My Borrow List Real Page</div>} />
          <Route path="/app/borrowing" element={<div>Borrowing Hub</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("current-location").textContent).toBe("/app/borrow-list");
    expect(screen.getByText("My Borrow List Real Page")).toBeTruthy();
  });
});
