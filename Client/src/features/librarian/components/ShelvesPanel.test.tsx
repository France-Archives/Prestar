// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listShelfOverview: vi.fn(),
  createShelf: vi.fn(),
  renameShelf: vi.fn(),
  deleteShelf: vi.fn(),
}));

vi.mock("@/services/booksService", () => mocks);

import ShelvesPanel from "./ShelvesPanel";

const stat = { totalCopies: 0, availableCopies: 0, distinctTitles: 0 };
const overview = (shelves: unknown[]) => ({
  shelves, totalShelves: shelves.length,
  unassigned: { id: null, shelfLocation: null, name: "Unassigned", ...stat },
});
const full = { id: "1", shelfLocation: "A1", name: "A1", ...stat, totalCopies: 2 };
const empty = { id: "2", shelfLocation: "B2", name: "B2", ...stat };

describe("ShelvesPanel", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.listShelfOverview.mockResolvedValue(overview([full, empty]));
    mocks.createShelf.mockResolvedValue({ id: "3", name: "C3", copyCount: 0 });
    mocks.renameShelf.mockResolvedValue({ id: "2", name: "B3", copyCount: 0 });
    mocks.deleteShelf.mockResolvedValue(undefined);
  });

  it("adds a shelf and reloads the list", async () => {
    render(<ShelvesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Add shelf" }));
    fireEvent.change(screen.getByLabelText(/Shelf name/), { target: { value: "C3" } });
    mocks.listShelfOverview.mockResolvedValue(overview([full, empty, { id: "3", shelfLocation: "C3", name: "C3", ...stat }]));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.createShelf).toHaveBeenCalledWith("C3"));
    expect(await screen.findByText("C3")).toBeTruthy();
  });

  it("renames a shelf", async () => {
    render(<ShelvesPanel />);
    const buttons = await screen.findAllByRole("button", { name: "Rename" });
    fireEvent.click(buttons[1]);
    fireEvent.change(screen.getByLabelText(/Shelf name/), { target: { value: "B3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.renameShelf).toHaveBeenCalledWith("2", "B3"));
  });

  it("deletes an empty shelf after confirming and disables delete when it has copies", async () => {
    render(<ShelvesPanel />);
    const deletes = await screen.findAllByRole("button", { name: "Delete" });
    expect((deletes[0] as HTMLButtonElement).disabled).toBe(true);
    expect((deletes[1] as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(deletes[1]);
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mocks.deleteShelf).toHaveBeenCalledWith("2"));
  });
});
