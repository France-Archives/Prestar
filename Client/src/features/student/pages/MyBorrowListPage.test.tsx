// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MyBorrowListPage from "./MyBorrowListPage";
import { BorrowListProvider } from "@/context/BorrowListContext";
import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/utils/errors";

const mocks = vi.hoisted(() => ({
  getBook: vi.fn(),
  createBorrowingRequest: vi.fn(),
  createReservation: vi.fn(),
  getMyCorSummary: vi.fn(),
  getStudentDashboard: vi.fn(),
}));
vi.mock("@/services/booksService", () => ({ getBook: mocks.getBook }));
vi.mock("@/services/borrowingService", () => ({ createBorrowingRequest: mocks.createBorrowingRequest }));
vi.mock("@/services/reservationsService", () => ({ createReservation: mocks.createReservation }));
vi.mock("@/services/verificationService", () => ({ getMyCorSummary: mocks.getMyCorSummary }));
vi.mock("@/services/reportsService", () => ({ getStudentDashboard: mocks.getStudentDashboard }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));

const book = (id: string, availableCopies: number) => ({
  id, isbn: null, title: `Book ${id}`, description: null, category: null, authors: [], coverImageUrl: null,
  availability: { availableCopies, totalUsableCopies: 2 },
});

function seed(...ids: string[]) {
  sessionStorage.setItem("prestar.borrowList.u1", JSON.stringify(ids.map((id) => ({ book: book(id, 1), requestedDurationDays: 14, selected: true }))));
}

async function submit(count: number) {
  const label = count === 1 ? "Submit 1 copy" : `Submit ${count} copies`;
  fireEvent.click(await screen.findByRole("button", { name: label }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: label }));
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <BorrowListProvider>
          <MyBorrowListPage />
        </BorrowListProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  mocks.createBorrowingRequest.mockResolvedValue({ message: "Request approved." });
  mocks.createReservation.mockResolvedValue({});
  mocks.getMyCorSummary.mockResolvedValue({ status: "APPROVED", currentTerm: null, latest: null });
  mocks.getStudentDashboard.mockResolvedValue({ cor: { status: "APPROVED", currentTerm: null }, commitments: { active: 0, max: 10 } });
});
afterEach(cleanup);

describe("MyBorrowListPage", () => {
  it("offers a quantity stepper per title (default 1 copy)", async () => {
    seed("1");
    mocks.getBook.mockResolvedValue(book("1", 2));
    renderPage();
    await screen.findByRole("heading", { name: "Book 1" });
    expect((screen.getByRole("spinbutton", { name: "Quantity" }) as HTMLInputElement).value).toBe("1");
  });

  it("uses fresh availability, not the stored copy, and reserves once when no copy is left", async () => {
    seed("1");
    mocks.getBook.mockResolvedValue(book("1", 0));
    renderPage();
    const submitButton = await screen.findByRole("button", { name: "Submit 1 copy" });
    await waitFor(() => expect((submitButton as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByLabelText("Reserve this title instead of borrowing it"));
    await waitFor(() => expect((submitButton as HTMLButtonElement).disabled).toBe(false));
    await submit(1);
    await waitFor(() => expect(mocks.createReservation).toHaveBeenCalledTimes(1));
    expect(mocks.createReservation).toHaveBeenCalledWith({ bookId: "1", requestedDurationDays: 14 });
    expect(mocks.createBorrowingRequest).not.toHaveBeenCalled();
  });

  it("removes succeeded titles and keeps the failed one with its own reason under the item", async () => {
    seed("1", "2", "3");
    mocks.getBook.mockImplementation(async (id: string) => book(id, 1));
    mocks.createBorrowingRequest.mockImplementation(async ({ bookId }: { bookId: string }) => {
      if (bookId === "2") throw new ApiError("CONFLICT", "No copy of Book 2 is available anymore.", 409);
      return { message: `Approved ${bookId}.` };
    });
    renderPage();
    await submit(3);
    expect(await screen.findByText(/No copy of Book 2 is available anymore/)).toBeTruthy();
    expect(mocks.createBorrowingRequest).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("prestar.borrowList.u1") ?? "[]").map((item: { book: { id: string } }) => item.book.id)).toEqual(["2"]));
    expect(screen.getByRole("heading", { name: "Book 2" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Book 1" })).toBeNull());
  });

  it("lets the student remove a title whose availability cannot be loaded", async () => {
    seed("1", "2");
    mocks.getBook.mockImplementation(async (id: string) => {
      if (id === "2") throw new Error("gone");
      return book(id, 1);
    });
    renderPage();
    expect(await screen.findByText(/Availability could not be checked/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Submit 2 copies" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await waitFor(() => expect((screen.getByRole("button", { name: "Submit 1 copy" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("shows fresh author and title from the server, disables submit when COR is unverified", async () => {
    sessionStorage.setItem("prestar.borrowList.u1", JSON.stringify([{
      book: {
        ...book("110", 1),
        title: "A Brief History of Time",
        authors: [{ id: "665", name: "Donald Knuth" }],
      },
      requestedDurationDays: 7,
      selected: true,
    }]));
    mocks.getBook.mockResolvedValue({
      ...book("110", 5),
      title: "A Brief History of Time",
      authors: [{ id: "665", name: "Stephen Hawking" }],
    });
    mocks.getMyCorSummary.mockResolvedValue({ status: "NOT_SUBMITTED", currentTerm: null, latest: null });

    renderPage();
    expect(await screen.findByText("1 of 1 selected · 1 copy")).toBeTruthy();
    expect(screen.getAllByText(/Stephen Hawking/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Donald Knuth/)).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("You need a verified COR for this term before you can borrow.");
    expect(screen.getByRole("link", { name: "Upload COR" })).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Submit 1 copy" }) as HTMLButtonElement).disabled).toBe(true));
  });

  it("submits only selected titles, lists only selected in confirm dialog, and keeps unselected titles with their duration", async () => {
    sessionStorage.setItem("prestar.borrowList.u1", JSON.stringify([
      { book: book("1", 1), requestedDurationDays: 7, selected: true },
      { book: book("2", 1), requestedDurationDays: 21, selected: false },
      { book: book("3", 1), requestedDurationDays: 14, selected: true },
    ]));
    mocks.getBook.mockImplementation(async (id: string) => book(id, 1));

    renderPage();
    expect(await screen.findByText("2 of 3 selected · 2 copies")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit 2 copies" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Book 1");
    expect(dialog.textContent).toContain("Book 3");
    expect(dialog.textContent).not.toContain("Book 2");

    fireEvent.click(within(dialog).getByRole("button", { name: "Submit 2 copies" }));
    await waitFor(() => expect(mocks.createBorrowingRequest).toHaveBeenCalledTimes(2));

    const stored = JSON.parse(sessionStorage.getItem("prestar.borrowList.u1") ?? "[]");
    expect(stored.map((e: { book: { id: string }; requestedDurationDays: number; selected: boolean }) => [e.book.id, e.requestedDurationDays, e.selected])).toEqual([
      ["2", 21, false],
    ]);
  });

  it("stops selection at the server's active borrow limit and explains why", async () => {
    seed("1", "2", "3");
    mocks.getBook.mockImplementation(async (id: string) => book(id, 1));
    mocks.getStudentDashboard.mockResolvedValue({
      cor: { status: "APPROVED", currentTerm: null },
      commitments: { active: 8, max: 10 },
    });

    renderPage();
    expect(await screen.findByText("2 of 3 selected · 2 copies")).toBeTruthy();
    expect(screen.getByText(/Selection limit reached/)).toBeTruthy();
    expect((screen.getByLabelText("Select Book 3") as HTMLInputElement).disabled).toBe(true);
  });

  it("removes immediately, shows Undo toast, and restores in the same spot with the same duration", async () => {
    sessionStorage.setItem("prestar.borrowList.u1", JSON.stringify([
      { book: book("1", 1), requestedDurationDays: 7, selected: true },
      { book: book("2", 1), requestedDurationDays: 21, selected: true },
      { book: book("3", 1), requestedDurationDays: 14, selected: true },
    ]));
    mocks.getBook.mockImplementation(async (id: string) => book(id, 1));

    renderPage();
    await screen.findByRole("heading", { name: "Book 2" });
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);

    expect(await screen.findByText("Removed Book 2")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Book 2" })).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByRole("heading", { name: "Book 2" });

    const headings = screen.getAllByRole("heading", { level: 2 }).map((el) => el.textContent);
    expect(headings).toEqual(["Book 1", "Book 2", "Book 3"]);
    const stored = JSON.parse(sessionStorage.getItem("prestar.borrowList.u1") ?? "[]");
    expect(stored.map((entry: { book: { id: string }; requestedDurationDays: number }) => [entry.book.id, entry.requestedDurationDays])).toEqual([
      ["1", 7],
      ["2", 21],
      ["3", 14],
    ]);
  });
});
