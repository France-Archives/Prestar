// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import StaffRequestsHubPage from "./StaffRequestsHubPage";
import StaffCirculationHubPage from "./StaffCirculationHubPage";
import StaffFinesHubPage from "./StaffFinesHubPage";
import StaffBooksHubPage from "./StaffBooksHubPage";

const mocks = vi.hoisted(() => ({
  currentUser: {
    id: "staff-1",
    email: "staff@example.test",
    role: "LIBRARIAN" as "LIBRARIAN" | "ADMIN",
    accountStatus: "ACTIVE",
    emailVerifiedAt: null,
    emailVerified: true,
    displayName: "Test Staff",
    student: null,
    librarian: null,
  },
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: mocks.currentUser,
  }),
}));

vi.mock("@/hooks/useToast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

// Mock services to return empty data quickly
vi.mock("@/services/librarianService", () => ({
  listStaffBorrowingRequests: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } }),
  listBooksToRelease: vi.fn().mockResolvedValue([]),
  listActiveLoans: vi.fn().mockResolvedValue([]),
  listClosedLoansPage: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 } }),
  reviewBorrowingRequest: vi.fn().mockResolvedValue({}),
  markLoanLost: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/services/renewalsService", () => ({
  listStaffRenewals: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/reservationsService", () => ({
  listStaffReservations: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/services/finesService", () => ({
  listFinesPage: vi.fn().mockResolvedValue({
    data: [
      {
        id: "fine-1",
        student: { id: "s-1", firstName: "Jane", lastName: "Doe", studentNumber: "2024-0001" },
        bookTitle: "Clean Code",
        fineType: "OVERDUE",
        fineTypeLabel: "Overdue",
        amount: 50,
        balance: 50,
        status: "UNPAID",
        recordedAt: new Date().toISOString(),
      },
    ],
    meta: { page: 1, pageSize: 15, total: 1 },
  }),
  listPaymentsPage: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 15, total: 0 }, summary: { online: { count: 0, amount: 0 }, cash: { count: 0, amount: 0 }, total: { count: 0, amount: 0 } } }),
  getUnpaidFineById: vi.fn().mockResolvedValue({
    id: "fine-1",
    student: { id: "s-1", firstName: "Jane", lastName: "Doe", studentNumber: "2024-0001" },
    bookTitle: "Clean Code",
    fineType: "OVERDUE",
    fineTypeLabel: "Overdue",
    amount: 50,
    balance: 50,
    status: "UNPAID",
    recordedAt: new Date().toISOString(),
  }),
  waiveFine: vi.fn().mockResolvedValue({}),
}));

vi.mock("@/services/booksService", () => ({
  listBooksForStaff: vi.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 10, total: 0 } }),
  listCategories: vi.fn().mockResolvedValue([]),
  listAuthors: vi.fn().mockResolvedValue([]),
  listShelfLocator: vi.fn().mockResolvedValue({ data: [], pagination: { totalPages: 1 } }),
  listShelfOverview: vi.fn().mockResolvedValue({ shelves: [], totalShelves: 0, unassigned: { name: "", totalCopies: 0, availableCopies: 0, distinctTitles: 0 } }),
  listAllCopies: vi.fn().mockResolvedValue([]),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.currentUser.role = "LIBRARIAN";
});

describe("StaffRequestsHubPage", () => {
  it("defaults to 'All requests' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/requests"]}>
        <Routes>
          <Route path="/staff/requests" element={<StaffRequestsHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Requests" })).toBeTruthy();
    expect(await screen.findByPlaceholderText("Search student, book or barcode…")).toBeTruthy();
  });

  it("opens 'Ready for pickup' tab when ?tab=release is in URL", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/requests?tab=release"]}>
        <Routes>
          <Route path="/staff/requests" element={<StaffRequestsHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Ready for pickup" })).toBeTruthy();
    expect(await screen.findByPlaceholderText("Search student, number, book or barcode…")).toBeTruthy();
  });

  it("falls back to 'All requests' when tab parameter is unknown", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/requests?tab=unknown"]}>
        <Routes>
          <Route path="/staff/requests" element={<StaffRequestsHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Requests" })).toBeTruthy();
  });
});

describe("StaffCirculationHubPage", () => {
  it("defaults to 'Returns and loans' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/returns"]}>
        <Routes>
          <Route path="/staff/returns" element={<StaffCirculationHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Loans and returns" })).toBeTruthy();
    expect(await screen.findByPlaceholderText("Search student, number, copy code or book title…")).toBeTruthy();
  });

  it("opens 'Renewals' tab and displays automatic approval note", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/returns?tab=extensions"]}>
        <Routes>
          <Route path="/staff/returns" element={<StaffCirculationHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Renewals" })).toBeTruthy();
    expect(
      await screen.findByText(
        "Renewals are approved automatically. A student is refused when someone is waiting for the book.",
      ),
    ).toBeTruthy();
  });

  it("opens 'Waiting list' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/returns?tab=waiting"]}>
        <Routes>
          <Route path="/staff/returns" element={<StaffCirculationHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Waiting list" })).toBeTruthy();
    expect(await screen.findByPlaceholderText("Search book, student or number…")).toBeTruthy();
  });

  it("falls back to 'Returns and loans' on unknown tab", () => {
    render(
      <MemoryRouter initialEntries={["/staff/returns?tab=invalid"]}>
        <Routes>
          <Route path="/staff/returns" element={<StaffCirculationHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Loans and returns" })).toBeTruthy();
  });
});

describe("StaffFinesHubPage and Waive permission", () => {
  it("defaults to 'Fines' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/fines"]}>
        <Routes>
          <Route path="/staff/fines" element={<StaffFinesHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Fines" })).toBeTruthy();
    expect(await screen.findByText("Clean Code")).toBeTruthy();
  });

  it("auto-activates 'Record payment' tab when fineId query param is provided", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/fines?fineId=fine-1"]}>
        <Routes>
          <Route path="/staff/fines" element={<StaffFinesHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Record payment" })).toBeTruthy();
    expect(await screen.findByText("Payment history")).toBeTruthy();
  });

  it("hides the Waive button for Librarians", async () => {
    mocks.currentUser.role = "LIBRARIAN";
    render(
      <MemoryRouter initialEntries={["/staff/fines"]}>
        <Routes>
          <Route path="/staff/fines" element={<StaffFinesHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Clean Code");
    expect(screen.getByRole("link", { name: "Record payment" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Waive" })).toBeNull();
  });

  it("shows the Waive button for Admins", async () => {
    mocks.currentUser.role = "ADMIN";
    render(
      <MemoryRouter initialEntries={["/staff/fines"]}>
        <Routes>
          <Route path="/staff/fines" element={<StaffFinesHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText("Clean Code");
    expect(screen.getByRole("link", { name: "Record payment" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Waive" })).toBeTruthy();
  });
});

describe("StaffBooksHubPage", () => {
  it("defaults to 'Books' tab and only mounts the active panel", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/books"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "All books" })).toBeTruthy();
    expect(await screen.findByPlaceholderText("Search title, ISBN, publisher, or author…")).toBeTruthy();
    // Inactive panels should not be mounted
    expect(screen.queryByLabelText("Shelf summary")).toBeNull();
  });

  it("opens 'Categories' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/books?tab=categories"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Categories" })).toBeTruthy();
    expect(await screen.findByPlaceholderText("Search category name or description…")).toBeTruthy();
  });

  it("opens 'Authors' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/books?tab=authors"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Authors" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Add author" })).toBeTruthy();
  });

  it("opens 'Shelf locations' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/books?tab=shelves"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Shelf locations" })).toBeTruthy();
    expect(await screen.findByLabelText("Shelf summary")).toBeTruthy();
  });

  it("opens 'Shelves' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/books?tab=shelf-list"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Shelves" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Add shelf" })).toBeTruthy();
  });

  it("a librarian without shelf permission who opens Shelves lands on All books", async () => {
    const saved = mocks.currentUser;
    mocks.currentUser = { ...saved, permissions: ["CIRCULATION"] } as typeof saved;
    try {
      render(
        <MemoryRouter initialEntries={["/staff/books?tab=shelf-list"]}>
          <Routes>
            <Route path="/staff/books" element={<StaffBooksHubPage />} />
          </Routes>
        </MemoryRouter>,
      );
      expect(screen.getByRole("heading", { level: 1, name: "All books" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Add shelf" })).toBeNull();
    } finally {
      mocks.currentUser = saved;
    }
  });

  it("opens 'Damaged and lost copies' tab", async () => {
    render(
      <MemoryRouter initialEntries={["/staff/books?tab=maintenance"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Damaged and lost" })).toBeTruthy();
    expect(await screen.findByRole("tab", { name: /Maintenance/i })).toBeTruthy();
  });

  it("falls back to 'Books' tab on invalid tab", () => {
    render(
      <MemoryRouter initialEntries={["/staff/books?tab=invalidTab"]}>
        <Routes>
          <Route path="/staff/books" element={<StaffBooksHubPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "All books" })).toBeTruthy();
  });
});
