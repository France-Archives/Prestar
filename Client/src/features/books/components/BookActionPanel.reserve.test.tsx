// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookDetail } from "@/types";
import { pickOption } from "@/test/pickOption";

const svc = vi.hoisted(() => ({ createReservation: vi.fn(), getStudentDashboard: vi.fn() }));
vi.mock("@/services/reservationsService", () => ({ createReservation: svc.createReservation }));
vi.mock("@/services/reportsService", () => ({ getStudentDashboard: svc.getStudentDashboard }));
vi.mock("@/services/borrowingService", () => ({}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1", role: "STUDENT" } }) }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/context/BorrowListContext", () => ({
  useBorrowList: () => ({ items: [], upsertBook: vi.fn(), updateItem: vi.fn(), removeItem: vi.fn() }),
}));

import { BookActionPanel } from "./BookDetailParts";

const noCopies = {
  id: "5", title: "Clean Code", authors: [{ id: "a1", name: "Robert Martin" }], coverImageUrl: null,
  category: { id: "c1", name: "Software" }, availability: { availableCopies: 0, totalUsableCopies: 1 },
} as unknown as BookDetail;

beforeEach(() => {
  svc.createReservation.mockReset().mockResolvedValue({});
  svc.getStudentDashboard.mockResolvedValue(null);
});
afterEach(cleanup);

describe("joining a waiting list from the book page", () => {
  const openJoin = async () => {
    render(<MemoryRouter><BookActionPanel book={noCopies} authors="Robert Martin" reload={() => {}} /></MemoryRouter>);
    await userEvent.click(screen.getByRole("button", { name: "Join the reservation queue" }));
    return screen.getByRole("dialog");
  };

  it("asks for the loan length and sends the days the student picked", async () => {
    const dialog = await openJoin();
    await pickOption(userEvent.setup(), within(dialog).getByRole("combobox", { name: /loan duration/i }), "14 days");
    await userEvent.click(within(dialog).getByRole("button", { name: "Join queue" }));
    expect(svc.createReservation).toHaveBeenCalledWith({ bookId: "5", requestedDurationDays: 14 });
  });

  it("starts at 7 days when the student keeps the default", async () => {
    const dialog = await openJoin();
    await userEvent.click(within(dialog).getByRole("button", { name: "Join queue" }));
    expect(svc.createReservation).toHaveBeenCalledWith({ bookId: "5", requestedDurationDays: 7 });
  });
});
