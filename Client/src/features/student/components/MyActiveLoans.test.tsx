// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Loan } from "@/types";

const getDeskCode = vi.hoisted(() => vi.fn());
vi.mock("@/services/reportsService", () => ({ getDeskCode }));
vi.mock("@/services/renewalsService", () => ({ createRenewal: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("qrcode", () => ({ default: { toString: vi.fn().mockResolvedValue("<svg xmlns='http://www.w3.org/2000/svg'/>") } }));
vi.mock("./useStudentBookCovers", () => ({ useStudentBookCovers: () => ({ lookup: () => ({ coverImageUrl: null, author: null }) }) }));

import MyActiveLoans from "./MyActiveLoans";

const loan = (id: string): Loan => ({
  id, bookId: id, bookTitle: `Book ${id}`, copyId: id, copyBarcode: `ACC-${id}`, status: "ACTIVE",
  borrowedAt: "2026-12-01T00:00:00Z", dueAt: "2026-12-20T00:00:00Z", returnedAt: null, renewedCount: 0,
});
afterEach(() => { cleanup(); getDeskCode.mockReset(); });
const box = (n: string) => screen.getByRole("checkbox", { name: `Return together: Book ${n}` });
const code = (c: string) => getDeskCode.mockResolvedValue({ code: c, refreshAt: new Date(Date.now() + 300_000).toISOString() });

describe("MyActiveLoans return codes", () => {
  it("Show code on a loan asks for loans=<id>", async () => {
    code("AB-123456-R5");
    render(<MyActiveLoans loans={[loan("5")]} />);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0); // one loan: nothing to tick
    await userEvent.click(screen.getByRole("button", { name: "Show code" }));
    await screen.findByText("AB-123456-R5");
    expect(getDeskCode).toHaveBeenCalledWith("loans", ["5"]);
  });

  it("ticking 2+ loans shows one code for all, with the titles", async () => {
    code("AB-123456-R1R3");
    render(<MyActiveLoans loans={[loan("1"), loan("2"), loan("3")]} />);
    await userEvent.click(box("1"));
    expect(screen.queryByText(/books picked/)).toBeNull(); // 2 or more only
    await userEvent.click(box("3"));
    await userEvent.click(screen.getByRole("button", { name: /Show code for 2 books/ }));
    await screen.findByText("AB-123456-R1R3");
    expect(getDeskCode).toHaveBeenCalledWith("loans", ["1", "3"]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Book 1")).toBeTruthy();
    expect(within(dialog).getByText("Book 3")).toBeTruthy();
    expect(within(dialog).queryByText("Book 2")).toBeNull();
  });
});
