// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BorrowingRequest } from "@/types";

const list = vi.hoisted(() => vi.fn());
const getDeskCode = vi.hoisted(() => vi.fn());
vi.mock("@/services/borrowingService", () => ({ listMyBorrowingRequests: list, cancelBorrowingRequest: vi.fn() }));
vi.mock("@/services/reportsService", () => ({ getDeskCode }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("qrcode", () => ({ default: { toString: vi.fn().mockResolvedValue("<svg xmlns='http://www.w3.org/2000/svg'/>") } }));
vi.mock("../components/useStudentBookCovers", () => ({ useStudentBookCovers: () => ({ lookup: () => ({ coverImageUrl: null, author: null }) }) }));

import { MyRequestsPanel } from "./MyRequestsPage";

const req = (id: string, status: BorrowingRequest["status"] = "APPROVED"): BorrowingRequest => ({
  id, bookId: id, bookTitle: `Book ${id}`, assignedCopyId: id, requestedDurationDays: 7, status,
  requestedAt: "2026-12-01T00:00:00Z", approvedAt: "2026-12-02T00:00:00Z", pickupDeadline: "2026-12-12T00:00:00Z", claimedAt: null, decisionReason: null,
});
afterEach(() => { cleanup(); list.mockReset(); getDeskCode.mockReset(); });
const renderPanel = () => render(<MemoryRouter><MyRequestsPanel /></MemoryRouter>);
const box = (n: string) => screen.getByRole("checkbox", { name: `Pick up together: Book ${n}` });

describe("MyRequestsPanel pick up together", () => {
  it("shows no checkboxes with fewer than 2 ready books", async () => {
    list.mockResolvedValue([req("1"), req("2", "PENDING")]);
    renderPanel();
    await screen.findByRole("heading", { name: "Book 1" });
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("shows a checkbox on each ready card only, and the bar from 2 ticks", async () => {
    list.mockResolvedValue([req("1"), req("2"), req("3"), req("4", "PENDING")]);
    renderPanel();
    await screen.findByRole("heading", { name: "Book 1" });
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    await userEvent.click(box("1"));
    expect(screen.queryByText(/books picked/)).toBeNull();
    await userEvent.click(box("2"));
    expect(screen.getByText("2 books picked")).toBeTruthy();
    await userEvent.click(box("3"));
    expect(screen.getByText("3 books picked")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText(/books picked/)).toBeNull();
  });

  it("asks for a code carrying the picked request ids and lists the titles", async () => {
    list.mockResolvedValue([req("1"), req("2"), req("3")]);
    getDeskCode.mockResolvedValue({ code: "AB-123456-1-2", refreshAt: new Date(Date.now() + 300_000).toISOString() });
    renderPanel();
    await screen.findByRole("heading", { name: "Book 1" });
    await userEvent.click(box("1"));
    await userEvent.click(box("3"));
    await userEvent.click(screen.getByRole("button", { name: /Show code for 2 books/ }));
    await screen.findByText("AB-123456-1-2");
    expect(getDeskCode).toHaveBeenCalledWith("requests", ["1", "3"]);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Book 1")).toBeTruthy();
    expect(within(dialog).getByText("Book 3")).toBeTruthy();
    expect(within(dialog).queryByText("Book 2")).toBeNull();
  });

  it("Show code on a ready request asks for requests=<id>; no per-student code anywhere", async () => {
    list.mockResolvedValue([req("1"), req("2")]);
    getDeskCode.mockResolvedValue({ code: "AB-123456-P1", refreshAt: new Date(Date.now() + 300_000).toISOString() });
    renderPanel();
    await screen.findByRole("heading", { name: "Book 1" });
    expect(screen.queryByRole("button", { name: "Show library code" })).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: "Show code" })[0]);
    await screen.findByText("AB-123456-P1");
    expect(getDeskCode).toHaveBeenCalledWith("requests", ["1"]);
  });

  it("drops ticks of books that are no longer ready after a reload", async () => {
    list.mockResolvedValueOnce([req("1"), req("2"), req("3")]);
    renderPanel();
    await screen.findByRole("heading", { name: "Book 1" });
    await userEvent.click(box("1"));
    await userEvent.click(box("2"));
    expect(screen.getByText("2 books picked")).toBeTruthy();
    // a card's cancel reloads the list; 2 is now cancelled
    list.mockResolvedValue([req("1"), req("2", "CANCELLED"), req("3")]);
    await userEvent.click(screen.getAllByRole("button", { name: "Cancel request" })[1]);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel request" }));
    expect(await screen.findByRole("checkbox", { name: "Pick up together: Book 3" })).toBeTruthy();
    expect(screen.queryByText(/books picked/)).toBeNull();
  });
});
