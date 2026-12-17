// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listShelfLocator: vi.fn(),
  listShelfOverview: vi.fn(),
  createShelf: vi.fn(),
  renameShelf: vi.fn(),
  deleteShelf: vi.fn(),
  updateCopiesShelf: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "LIBRARIAN" } }) }));
vi.mock("@/services/booksService", () => mocks);

import { MemoryRouter } from "react-router-dom";
import ShelfLocatorPage from "./ShelfLocatorPage";

const stat = { totalCopies: 0, availableCopies: 0, distinctTitles: 0 };
const copy = {
  id: "101", bookId: "42", accessionNo: "ACC-101", barcode: "ACC-101", shelfLocation: "A1",
  conditionStatus: "Good", status: "Available", activeLoan: null,
  book: { title: "Systems Thinking", isbn: null, coverImageUrl: null, publisher: null, category: "Science", author: "A. Writer" },
};
const overview = (shelves: unknown[]) => ({
  shelves, totalShelves: shelves.length,
  unassigned: { id: null, shelfLocation: null, name: "Unassigned", ...stat },
});
const full = { id: "1", shelfLocation: "A1", name: "A1", ...stat, totalCopies: 2 };
const empty = { id: "2", shelfLocation: "B2", name: "B2", ...stat };

const renderPage = () => render(<MemoryRouter><ShelfLocatorPage hideHero /></MemoryRouter>);

describe("ShelfLocatorPage", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.listShelfLocator.mockResolvedValue({ data: [copy], pagination: { total: 1, page: 1, limit: 20, totalPages: 1 } });
    mocks.listShelfOverview.mockResolvedValue(overview([full, empty]));
    mocks.createShelf.mockResolvedValue({ id: "3", name: "C3", copyCount: 0 });
    mocks.renameShelf.mockResolvedValue({ id: "2", name: "B3", copyCount: 0 });
    mocks.deleteShelf.mockResolvedValue(undefined);
  });

  it("has no Add shelf button; shelves are managed on their own page", async () => {
    renderPage();
    await screen.findByText("ACC-101");
    expect(screen.queryByRole("button", { name: "Add shelf" })).toBeNull();
  });

  it("points to Books > Shelves when there are no shelves", async () => {
    mocks.listShelfOverview.mockResolvedValue(overview([]));
    renderPage();
    fireEvent.click(await screen.findByLabelText("Select ACC-101"));
    fireEvent.click(screen.getByRole("button", { name: "Move to shelf" }));
    const link = await screen.findByRole("link", { name: /Books → Shelves/ });
    expect(link.getAttribute("href")).toBe("/staff/books?tab=shelf-list");
  });

  it("bulk move offers only listed shelves, no free text", async () => {
    renderPage();
    fireEvent.click(await screen.findByLabelText("Select ACC-101"));
    fireEvent.click(screen.getByRole("button", { name: "Move to shelf" }));
    const field = await screen.findByRole("combobox", { name: /Shelf location/ });
    Element.prototype.scrollIntoView ??= () => {};
    fireEvent.click(field);
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Choose a shelf", "A1", "B2"]);
  });
});
