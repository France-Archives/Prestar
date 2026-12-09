// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookToRelease } from "@/types";

const svc = vi.hoisted(() => ({ listBooksToRelease: vi.fn(), lookupDeskCode: vi.fn(), checkHandoverEligibility: vi.fn(), batchHandover: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/services/librarianService", () => svc);

import { BooksToReleasePanel } from "./BooksToReleasePage";

const row = (n: string, first: string, id = n): BookToRelease => ({
  requestId: id, reservationId: null,
  student: { id: n, studentNumber: n, firstName: first, lastName: "Reyes" },
  book: { id: n, title: `Book of ${first}${id === n ? "" : " " + id}` },
  copy: { id: n, barcode: `ACC-${id}`, shelfLocation: null, section: null, shelfCode: null, levelOrRow: null, locationNotes: null },
  requestedDurationDays: 7, approvedAt: null, pickupDeadline: null, status: "APPROVED",
} as BookToRelease);
const student = (n: string, first: string) => ({ id: n, studentNumber: n, firstName: first, lastName: "Reyes", program: null, email: "x@y.z", accountStatus: "ACTIVE", kind: "PICKUP", requestIds: ["__"], loanIds: null });

afterEach(() => { cleanup(); Object.values(svc).forEach((m) => m.mockReset()); });
const renderPanel = () => render(<MemoryRouter><BooksToReleasePanel /></MemoryRouter>);
const lookupBox = () => screen.getByLabelText("Scan or type the student's code");

describe("BooksToReleasePanel", () => {
  it("filters to the found student's pickups by student number, and Clear restores", async () => {
    svc.listBooksToRelease.mockImplementation(async ({ search }: { search?: string }) =>
      search ? [row("2024-0002", "Ben")] : [row("2024-0001", "Ana"), row("2024-0002", "Ben")]);
    svc.lookupDeskCode.mockResolvedValue({ ...student("2024-0002", "Ben"), requestIds: ["2024-0002"] });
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
    svc.lookupDeskCode.mockResolvedValue({ ...student("2024-0009", "Cy"), requestIds: ["404"] });
    renderPanel();
    await screen.findByText("Book of Ana");
    await userEvent.type(lookupBox(), "ZZ-111111{Enter}");
    expect(await screen.findByText("No books waiting for Cy Reyes.")).toBeTruthy();
  });

  describe("batch release", () => {
    const waiting = [row("2024-0002", "Ben", "11"), row("2024-0002", "Ben", "12"), row("2024-0002", "Ben", "13")];
    const found = (picked: string[]) => ({ ...student("2024-0002", "Ben"), requestIds: picked });
    const scan = async () => {
      await screen.findByText("Book of Ben 11");
      await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
      await screen.findByText(/Showing/);
    };
    const ok = { studentId: "s", overdueLoans: [], unpaidFines: [], eligible: true, reasons: [], checkedAt: null, accountStatus: null, emailVerified: null, corStatus: null, activeCommitmentCount: null };

    it("has no checkboxes until a student is found", async () => {
      svc.listBooksToRelease.mockResolvedValue(waiting);
      renderPanel();
      await screen.findByText("Book of Ben 11");
      expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
      expect(screen.queryByRole("button", { name: /^Release/ })).toBeNull();
    });

    it("a pickup code shows only its books, ticked, with a note for a missing one and no Show all link", async () => {
      svc.listBooksToRelease.mockResolvedValue(waiting);
      svc.lookupDeskCode.mockResolvedValue(found(["11", "12", "99"]));
      renderPanel();
      await scan();
      expect(screen.queryByText("Book of Ben 13")).toBeNull();
      expect(screen.getByText("1 of the 3 picked books is no longer waiting.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Release 2 books" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
    });

    it("a single-book code shows just that book", async () => {
      svc.listBooksToRelease.mockResolvedValue(waiting);
      svc.lookupDeskCode.mockResolvedValue(found(["13"]));
      renderPanel();
      await scan();
      expect(screen.getByText("Book of Ben 13")).toBeTruthy();
      expect(screen.queryByText("Book of Ben 11")).toBeNull();
      expect(screen.getByRole("button", { name: "Release 1 book" })).toBeTruthy();
    });

    it("a return code shows the right message and no books", async () => {
      svc.listBooksToRelease.mockResolvedValue(waiting);
      svc.lookupDeskCode.mockResolvedValue({ ...student("2024-0002", "Ben"), kind: "RETURN", requestIds: null, loanIds: ["5"] });
      renderPanel();
      await screen.findByText("Book of Ben 11");
      await userEvent.type(lookupBox(), "3F-K7P4QX{Enter}");
      expect(await screen.findByText("This code is for returning books. Use Loans and returns.")).toBeTruthy();
      expect(screen.queryByText("Book of Ben 11")).toBeNull();
      expect(screen.queryByText(/Showing/)).toBeNull();
    });

    it("Release stays disabled until penalties, ID and every copy match, then reports partial results", async () => {
      svc.listBooksToRelease.mockResolvedValue(waiting);
      svc.lookupDeskCode.mockResolvedValue(found(["11", "12"]));
      svc.checkHandoverEligibility.mockResolvedValue(ok);
      svc.batchHandover.mockResolvedValue({
        released: 1, failed: 1,
        results: [{ requestId: "11", ok: true }, { requestId: "12", ok: false, code: "BARCODE_MISMATCH", message: "x" }],
      });
      renderPanel();
      await scan();
      await userEvent.click(screen.getByRole("button", { name: "Release 2 books" }));
      const dialog = await screen.findByRole("dialog");
      const release = () => within(dialog).getByRole("button", { name: "Release 2 books" }) as HTMLButtonElement;
      expect(release().disabled).toBe(true);
      await userEvent.click(within(dialog).getByRole("button", { name: "Check penalties" }));
      await userEvent.click(await within(dialog).findByRole("checkbox", { name: /school ID/ }));
      const fields = within(dialog).getAllByLabelText(/Copy code on the book/);
      await userEvent.type(fields[0], "acc-11");
      expect(release().disabled).toBe(true); // one copy still unmatched
      await userEvent.type(fields[1], "ACC-12");
      expect(release().disabled).toBe(false);
      await userEvent.click(release());
      await userEvent.click(within(screen.getAllByRole("dialog").at(-1)!).getByRole("button", { name: "Release 2 books" }));
      expect(svc.batchHandover).toHaveBeenCalledWith([
        { requestId: "11", copyBarcode: "acc-11" }, { requestId: "12", copyBarcode: "ACC-12" },
      ]);
      expect(await within(dialog).findByText(/released\. The loan has started/)).toBeTruthy();
      expect(within(dialog).getByText(/The code you entered is not the assigned copy\./)).toBeTruthy();
      expect(screen.getByRole("dialog")).toBeTruthy(); // not all succeeded: stays open
    });

    it("a request for several copies is released whole: the code of any of its copies is accepted, one code per request", async () => {
      const multi = { ...waiting[0], quantity: 3, copies: ["ACC-11", "ACC-91", "ACC-92"].map((b) => ({ ...waiting[0].copy, barcode: b })) } as BookToRelease;
      svc.listBooksToRelease.mockResolvedValue([multi, waiting[1], waiting[2]]);
      svc.lookupDeskCode.mockResolvedValue(found(["11", "12"]));
      svc.checkHandoverEligibility.mockResolvedValue(ok);
      svc.batchHandover.mockResolvedValue({ released: 2, failed: 0, results: [{ requestId: "11", ok: true }, { requestId: "12", ok: true }] });
      renderPanel();
      await scan();
      await userEvent.click(screen.getByRole("button", { name: "Release 2 books" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(/3 copies, released together/)).toBeTruthy();
      await userEvent.click(within(dialog).getByRole("button", { name: "Check penalties" }));
      await userEvent.click(await within(dialog).findByRole("checkbox", { name: /school ID/ }));
      const fields = within(dialog).getAllByLabelText(/Copy code on the book/);
      await userEvent.type(fields[0], "ACC-92"); // not the first copy
      await userEvent.type(fields[1], "ACC-12");
      const release = within(dialog).getByRole("button", { name: "Release 2 books" }) as HTMLButtonElement;
      expect(release.disabled).toBe(false);
      await userEvent.click(release);
      await userEvent.click(within(screen.getAllByRole("dialog").at(-1)!).getByRole("button", { name: "Release 2 books" }));
      expect(svc.batchHandover).toHaveBeenCalledWith([
        { requestId: "11", copyBarcode: "ACC-92" }, { requestId: "12", copyBarcode: "ACC-12" },
      ]);
    });

    it("blocked penalties keep Release disabled", async () => {
      svc.listBooksToRelease.mockResolvedValue(waiting);
      svc.lookupDeskCode.mockResolvedValue(found(["11", "12"]));
      svc.checkHandoverEligibility.mockResolvedValue({ ...ok, eligible: false, reasons: [{ code: "FINE", message: "Unpaid fine" }] });
      renderPanel();
      await scan();
      await userEvent.click(screen.getByRole("button", { name: "Release 2 books" }));
      const dialog = await screen.findByRole("dialog");
      await userEvent.click(within(dialog).getByRole("button", { name: "Check penalties" }));
      await userEvent.click(within(dialog).getByRole("checkbox", { name: /school ID/ }));
      const fields = within(dialog).getAllByLabelText(/Copy code on the book/);
      await userEvent.type(fields[0], "ACC-11");
      await userEvent.type(fields[1], "ACC-12");
      expect((within(dialog).getByRole("button", { name: "Release 2 books" }) as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
