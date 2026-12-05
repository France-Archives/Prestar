// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StaffLoan } from "@/types";

const returnLoan = vi.hoisted(() => vi.fn());
vi.mock("@/services/librarianService", () => ({ returnLoan }));

import ReturnConditionForm from "./ReturnConditionForm";

const loan = (copyBarcode = "ACC-0042"): StaffLoan => ({
  id: "9", bookId: "1", bookTitle: "Clean Code", copyId: "5", copyBarcode, status: "ACTIVE",
  borrowedAt: "2026-11-01T00:00:00Z", dueAt: "2026-12-01T00:00:00Z", returnedAt: null, renewedCount: 0,
  overdueDays: 0, student: { id: "s1", studentNumber: "2024-0001", firstName: "Ana", lastName: "Reyes" },
});
const confirmBtn = () => screen.getByRole("button", { name: "Confirm return" }) as HTMLButtonElement;
const field = () => screen.getByLabelText(/Copy code on the book/);

afterEach(() => { cleanup(); returnLoan.mockReset(); });

describe("ReturnConditionForm copy check", () => {
  it("unlocks Confirm return only when the typed code matches, ignoring case and surrounding spaces", async () => {
    render(<ReturnConditionForm loan={loan()} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(confirmBtn().disabled).toBe(true);
    await userEvent.type(field(), "acc-0043");
    expect(confirmBtn().disabled).toBe(true);
    await userEvent.clear(field());
    await userEvent.type(field(), " acc-0042 ");
    expect(confirmBtn().disabled).toBe(false);
  });

  it("does not scold a prefix while typing, but does once the code is full length or on blur", async () => {
    render(<ReturnConditionForm loan={loan()} onClose={vi.fn()} onDone={vi.fn()} />);
    await userEvent.type(field(), "ACC-00");
    expect(screen.queryByText(/This is not copy/)).toBeNull();
    await userEvent.tab();
    expect(screen.getByText("This is not copy ACC-0042. Check that you have the right book.")).toBeTruthy();
    await userEvent.type(field(), "4"); // typing hides it again until the length is reached
    expect(screen.queryByText(/This is not copy/)).toBeNull();
    await userEvent.type(field(), "3");
    expect(screen.getByText(/This is not copy ACC-0042/)).toBeTruthy();
  });

  it("a scanner's Enter in the field neither submits nor closes", async () => {
    const onClose = vi.fn();
    render(<ReturnConditionForm loan={loan()} onClose={onClose} onDone={vi.fn()} />);
    await userEvent.type(field(), "ACC-0042{Enter}");
    expect(onClose).not.toHaveBeenCalled();
    expect(returnLoan).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Confirm return" })).toBeTruthy();
  });

  it("explains a loan with no copy code instead of showing a field that can never match", () => {
    render(<ReturnConditionForm loan={loan("")} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByText("This loan has no copy code; it can't be returned here. Contact an admin.")).toBeTruthy();
    expect(screen.queryByLabelText(/Copy code on the book/)).toBeNull();
    expect(confirmBtn().disabled).toBe(true);
  });
});
