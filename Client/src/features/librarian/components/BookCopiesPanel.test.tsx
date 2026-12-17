// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pickOption } from "@/test/pickOption";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { current: { role: "LIBRARIAN" } },
  getBookCopies: vi.fn(),
  listShelfOverview: vi.fn(),
  updateCopyShelf: vi.fn(),
  updateCopiesShelf: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user.current }) }));
vi.mock("@/services/booksService", () => ({
  getBookCopies: mocks.getBookCopies,
  listShelfOverview: mocks.listShelfOverview,
  updateCopyShelf: mocks.updateCopyShelf,
  updateCopiesShelf: mocks.updateCopiesShelf,
}));

import { MemoryRouter } from "react-router-dom";
import BookCopiesPanel from "./BookCopiesPanel";

const result = {
  bookTitle: "Systems Thinking",
  totalCopies: 1,
  availableCopies: 1,
  copies: [{
    id: "101",
    bookId: "42",
    accessionNo: "ACC-101",
    barcode: "ACC-101",
    shelfLocation: "Shelf-1",
    conditionStatus: "Good",
    status: "Available",
    book: { title: "Systems Thinking", isbn: null, coverImageUrl: null, publisher: null, category: "Science", author: "A. Writer" },
    activeLoan: null,
  }],
};
const overview = {
  shelves: [
    { shelfLocation: "Shelf-1", name: "Shelf-1", totalCopies: 1, availableCopies: 1, distinctTitles: 1 },
    { shelfLocation: "Shelf-2", name: "Shelf-2", totalCopies: 2, availableCopies: 2, distinctTitles: 2 },
  ],
  totalShelves: 2,
  unassigned: { shelfLocation: null, name: "Unassigned", totalCopies: 0, availableCopies: 0, distinctTitles: 0 },
};

describe("BookCopiesPanel", () => {
  beforeEach(() => {
    mocks.user.current = { role: "LIBRARIAN" };
    mocks.getBookCopies.mockReset().mockResolvedValue(result);
    mocks.listShelfOverview.mockReset().mockResolvedValue(overview);
    mocks.updateCopyShelf.mockReset().mockResolvedValue(undefined);
    mocks.updateCopiesShelf.mockReset().mockResolvedValue(1);
  });

  it("moves one copy to a selected shelf", async () => {
    render(<MemoryRouter><BookCopiesPanel bookId="42" /></MemoryRouter>);
    const shelf = await screen.findByRole("combobox", { name: "New shelf for ACC-101" });
    await pickOption(userEvent.setup(), shelf, "Shelf-2");
    fireEvent.click(screen.getByRole("button", { name: "Move" }));

    await waitFor(() => expect(mocks.updateCopyShelf).toHaveBeenCalledWith("101", "Shelf-2"));
  });

  it("offers only listed shelves and hints when there are none", async () => {
    const { unmount } = render(<MemoryRouter><BookCopiesPanel bookId="42" /></MemoryRouter>);
    const shelf = await screen.findByRole("combobox", { name: "New shelf for ACC-101" });
    Element.prototype.scrollIntoView ??= () => {};
    fireEvent.click(shelf);
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Choose a shelf", "Shelf-1", "Shelf-2"]);
    unmount();
    mocks.listShelfOverview.mockResolvedValue({ ...overview, shelves: [], totalShelves: 0 });
    render(<MemoryRouter><BookCopiesPanel bookId="42" /></MemoryRouter>);
    expect((await screen.findByRole("link", { name: /Books → Shelves/ })).getAttribute("href")).toBe("/staff/books?tab=shelf-list");
  });

  it("confirms a bulk move of all copies of a book", async () => {
    render(<MemoryRouter><BookCopiesPanel bookId="42" /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Move all copies of this book" }));
    await pickOption(userEvent.setup(), screen.getByRole("combobox", { name: "New shelf location" }), "Shelf-2");
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(mocks.updateCopiesShelf).toHaveBeenCalledWith({ bookId: "42", shelfLocation: "Shelf-2" }));
  });

  it("shows copy details read-only without catalog capability", async () => {
    mocks.user.current = { role: "STUDENT" };
    render(<MemoryRouter><BookCopiesPanel bookId="42" /></MemoryRouter>);
    expect(await screen.findByText("Copy locations are read-only for your account.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "New shelf for ACC-101" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move all copies of this book" })).toBeNull();
  });
});
