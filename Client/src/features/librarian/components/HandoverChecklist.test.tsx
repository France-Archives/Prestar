// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookToRelease } from "@/types";
import { ApiError } from "@/utils/errors";

const svc = vi.hoisted(() => ({ checkHandoverEligibility: vi.fn(), claimHandover: vi.fn(), rejectHandover: vi.fn() }));
vi.mock("@/services/librarianService", () => svc);
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import HandoverChecklist from "./HandoverChecklist";

const item = {
  requestId: "41", reservationId: null,
  student: { id: "s1", studentNumber: "2024-0001", firstName: "Ana", lastName: "Reyes" },
  book: { id: "1", title: "Clean Code" },
  copy: { id: "5", barcode: "ACC-0042", shelfLocation: null, section: null, shelfCode: null, levelOrRow: null, locationNotes: null },
  requestedDurationDays: 7, approvedAt: null, pickupDeadline: null, status: "APPROVED",
} as BookToRelease;
const eligible = { studentId: "s1", checkedAt: null, eligible: true, accountStatus: "ACTIVE", emailVerified: true, corStatus: "APPROVED", activeCommitmentCount: 0, reasons: [], overdueLoans: [], unpaidFines: [] };

const confirmBtn = () => screen.getByRole("button", { name: "Confirm Handover" }) as HTMLButtonElement;
const idBox = () => screen.getByRole("checkbox", { name: /school ID/ });
const field = () => screen.getByLabelText(/Copy code on the book/);
const check = async () => userEvent.click(screen.getByRole("button", { name: "Review / Check" }));

afterEach(() => { cleanup(); Object.values(svc).forEach((m) => m.mockReset()); });

describe("HandoverChecklist copy check", () => {
  it("stays locked until eligible AND the ID is ticked AND the copy code matches", async () => {
    svc.checkHandoverEligibility.mockResolvedValue(eligible);
    render(<HandoverChecklist item={item} onChanged={vi.fn()} />);
    await userEvent.click(idBox());
    await userEvent.type(field(), "acc-0042");
    expect(confirmBtn().disabled).toBe(true); // not checked for eligibility yet
    await check();
    await waitFor(() => expect(confirmBtn().disabled).toBe(false));
    await userEvent.clear(field());
    await userEvent.type(field(), "ACC-9999");
    expect(confirmBtn().disabled).toBe(true);
    await userEvent.clear(field());
    await userEvent.type(field(), "ACC-0042");
    await userEvent.click(idBox());
    expect(confirmBtn().disabled).toBe(true);
  });

  it("does not unlock when the check finds the student ineligible", async () => {
    svc.checkHandoverEligibility.mockResolvedValue({ ...eligible, eligible: false });
    render(<HandoverChecklist item={item} onChanged={vi.fn()} />);
    await userEvent.click(idBox());
    await userEvent.type(field(), "ACC-0042");
    await check();
    await waitFor(() => expect(screen.getByRole("button", { name: "Review / Check" }).hasAttribute("disabled")).toBe(false));
    expect(confirmBtn().disabled).toBe(true);
  });

  it("sends the typed, trimmed code to claimHandover", async () => {
    svc.checkHandoverEligibility.mockResolvedValue(eligible);
    svc.claimHandover.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<HandoverChecklist item={item} onChanged={onChanged} />);
    await userEvent.click(idBox());
    await userEvent.type(field(), "  acc-0042 ");
    await check();
    await waitFor(() => expect(confirmBtn().disabled).toBe(false));
    await userEvent.click(confirmBtn());
    await userEvent.click(await screen.findByRole("button", { name: "Confirm handover" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(svc.claimHandover).toHaveBeenCalledWith("41", { copyBarcode: "acc-0042" });
  });

  it("shows a clear message on BARCODE_MISMATCH and keeps the form usable", async () => {
    svc.checkHandoverEligibility.mockResolvedValue(eligible);
    svc.claimHandover.mockRejectedValue(new ApiError("BARCODE_MISMATCH", "The scanned barcode does not match the assigned book copy.", 422));
    render(<HandoverChecklist item={item} onChanged={vi.fn()} />);
    await userEvent.click(idBox());
    await userEvent.type(field(), "ACC-0042");
    await check();
    await waitFor(() => expect(confirmBtn().disabled).toBe(false));
    await userEvent.click(confirmBtn());
    await userEvent.click(await screen.findByRole("button", { name: "Confirm handover" }));
    expect((await screen.findAllByText(/not the assigned copy/)).length).toBeGreaterThan(0);
    expect((field() as HTMLInputElement).value).toBe("ACC-0042");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirmBtn().disabled).toBe(false);
  });
});
