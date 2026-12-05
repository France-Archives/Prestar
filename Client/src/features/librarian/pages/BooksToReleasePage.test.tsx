// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookToRelease } from "@/types";

const svc = vi.hoisted(() => ({ listBooksToRelease: vi.fn(), lookupDeskCode: vi.fn() }));
vi.mock("@/services/librarianService", () => svc);

import { BooksToReleasePanel } from "./BooksToReleasePage";

const row = (n: string, first: string): BookToRelease => ({
  requestId: n, reservationId: null,
  student: { id: n, studentNumber: n, firstName: first, lastName: "Reyes" },
  book: { id: n, title: `Book of ${first}` },
  copy: { id: n, barcode: `ACC-${n}`, shelfLocation: null, section: null, shelfCode: null, levelOrRow: null, locationNotes: null },
  requestedDurationDays: 7, approvedAt: null, pickupDeadline: null, status: "APPROVED",
} as BookToRelease);
const student = (n: string, first: string) => ({ id: n, studentNumber: n, firstName: first, lastName: "Reyes", program: null, email: "x@y.z", accountStatus: "ACTIVE" });

afterEach(() => { cleanup(); Object.values(svc).forEach((m) => m.mockReset()); });
const renderPanel = () => render(<MemoryRouter><BooksToReleasePanel /></MemoryRouter>);
const lookupBox = () => screen.getByLabelText("Scan or type the student's code");

describe("BooksToReleasePanel", () => {
  it("filters to the found student's pickups by student number, and Clear restores", async () => {
    svc.listBooksToRelease.mockImplementation(async ({ search }: { search?: string }) =>
      search ? [row("2024-0002", "Ben")] : [row("2024-0001", "Ana"), row("2024-0002", "Ben")]);
    svc.lookupDeskCode.mockResolvedValue(student("2024-0002", "Ben"));
    renderPanel();
    await screen.findByText("Book of Ana");
    await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
    await screen.findByText(/Showing/);
    expect(svc.listBooksToRelease).toHaveBeenLastCalledWith({ search: "2024-0002" });
    expect(screen.queryByText("Book of Ana")).toBeNull();
    expect(screen.getByText("Book of Ben")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("Book of Ana")).toBeTruthy();
  });

  it("says so when the found student has nothing waiting", async () => {
    svc.listBooksToRelease.mockImplementation(async ({ search }: { search?: string }) => (search ? [] : [row("2024-0001", "Ana")]));
    svc.lookupDeskCode.mockResolvedValue(student("2024-0009", "Cy"));
    renderPanel();
    await screen.findByText("Book of Ana");
    await userEvent.type(lookupBox(), "ZZ-111111{Enter}");
    expect(await screen.findByText("No books waiting for Cy Reyes.")).toBeTruthy();
  });
});
