// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MyBorrowListPage from "./MyBorrowListPage";
import { BorrowListProvider } from "@/context/BorrowListContext";
import { ApiError } from "@/utils/errors";

const mocks = vi.hoisted(() => ({
  getBook: vi.fn(),
  createBorrowingRequest: vi.fn(),
  createReservation: vi.fn(),
}));
vi.mock("@/services/booksService", () => ({ getBook: mocks.getBook }));
vi.mock("@/services/borrowingService", () => ({ createBorrowingRequest: mocks.createBorrowingRequest }));
vi.mock("@/services/reservationsService", () => ({ createReservation: mocks.createReservation }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));

const book = (id: string, availableCopies: number) => ({
  id, isbn: null, title: `Book ${id}`, description: null, category: null, authors: [], coverImageUrl: null,
  availability: { availableCopies, totalUsableCopies: 2 },
});

function seed(...ids: string[]) {
  sessionStorage.setItem("prestar.borrowList.u1", JSON.stringify(ids.map((id) => ({ book: book(id, 1), requestedDurationDays: 14 }))));
}

async function submit() {
  fireEvent.click(await screen.findByRole("button", { name: "Submit reviewed list" }));
  fireEvent.click(await screen.findByRole("button", { name: "Submit list" }));
}

function renderPage() {
  return render(<MemoryRouter><BorrowListProvider><MyBorrowListPage /></BorrowListProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  mocks.createBorrowingRequest.mockResolvedValue({ message: "Request approved." });
  mocks.createReservation.mockResolvedValue({});
});
afterEach(cleanup);

describe("MyBorrowListPage", () => {
  it("offers no quantity input", async () => {
    seed("1");
    mocks.getBook.mockResolvedValue(book("1", 2));
    renderPage();
    await screen.findByText("Book 1");
    expect(screen.queryByText(/quantity/i)).toBeNull();
  });

  it("uses fresh availability, not the stored copy, and reserves once when no copy is left", async () => {
    seed("1"); // stored as available, the server now says 0
    mocks.getBook.mockResolvedValue(book("1", 0));
    renderPage();
    const submitButton = await screen.findByRole("button", { name: "Submit reviewed list" });
    await waitFor(() => expect((submitButton as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByLabelText("Reserve this title instead of borrowing it"));
    await waitFor(() => expect((submitButton as HTMLButtonElement).disabled).toBe(false));
    await submit();
    await waitFor(() => expect(mocks.createReservation).toHaveBeenCalledTimes(1));
    expect(mocks.createReservation).toHaveBeenCalledWith({ bookId: "1", requestedDurationDays: 14 });
    expect(mocks.createBorrowingRequest).not.toHaveBeenCalled();
  });

  it("removes succeeded titles and keeps the failed one with its own reason", async () => {
    seed("1", "2", "3");
    mocks.getBook.mockImplementation(async (id: string) => book(id, 1));
    mocks.createBorrowingRequest.mockImplementation(async ({ bookId }: { bookId: string }) => {
      if (bookId === "2") throw new ApiError("CONFLICT", "No copy of Book 2 is available anymore.", 409);
      return { message: `Approved ${bookId}.` };
    });
    renderPage();
    await submit();
    expect(await screen.findByText(/No copy of Book 2 is available anymore/)).toBeTruthy();
    expect(mocks.createBorrowingRequest).toHaveBeenCalledTimes(3);
    expect(mocks.createBorrowingRequest).toHaveBeenCalledWith({ bookId: "1", requestedDurationDays: 14 });
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("prestar.borrowList.u1") ?? "[]").map((item: { book: { id: string } }) => item.book.id)).toEqual(["2"]));
    expect(screen.getByRole("heading", { name: "Book 2" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Book 1" })).toBeNull();
  });

  it("lets the student remove a title whose availability cannot be loaded", async () => {
    seed("1", "2");
    mocks.getBook.mockImplementation(async (id: string) => {
      if (id === "2") throw new Error("gone");
      return book(id, 1);
    });
    renderPage();
    expect(await screen.findByText(/Availability could not be checked/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Submit reviewed list" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    await waitFor(() => expect((screen.getByRole("button", { name: "Submit reviewed list" }) as HTMLButtonElement).disabled).toBe(false));
  });
});
