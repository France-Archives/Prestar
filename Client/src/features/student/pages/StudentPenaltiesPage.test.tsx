// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const getMyPenalties = vi.hoisted(() => vi.fn());
const payOnline = vi.hoisted(() => vi.fn());

vi.mock("@/services/finesService", () => ({ getMyPenalties, payOnline }));

import StudentPenaltiesPage from "./StudentPenaltiesPage";

const penalty = {
  id: "penalty-1",
  amount: 200,
  paidAmount: 0,
  balance: 200,
  status: "UNPAID",
  fineType: "DAMAGED_BOOK",
  fineTypeLabel: "Damaged book",
  recordedAt: "2026-10-24T10:00:00.000Z",
  student: { id: "student-1", studentNumber: "S-1", firstName: "Ada", lastName: "Lovelace" },
  bookTitle: "Algorithms",
  notes: null,
};

function Where() {
  return <div data-testid="where">{useLocation().search}</div>;
}

function renderPage(url = "/") {
  return render(<MemoryRouter initialEntries={[url]}><StudentPenaltiesPage /><Where /></MemoryRouter>);
}

const onFine = { ...penalty, amount: 100, balance: 100, onlineFee: 13, onlineTotal: 113 };
const onData = (fines: unknown[] = [onFine]) => ({
  fines, totalBalance: 100, message: "Pay online with GCash, Maya or card, or in cash at the library counter.",
  onlinePayment: { enabled: true, feePercent: 3, feeFixed: 10 },
});
const assign = vi.fn();

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  vi.clearAllMocks();
});

describe("student penalties page", () => {
  it("shows a loading state while the penalties request is pending", () => {
    getMyPenalties.mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("shows the status banner, balance card, and fine details", async () => {
    getMyPenalties.mockResolvedValue({
      fines: [penalty],
      totalBalance: 200,
      message: "Please pay in cash at the library counter. The library accepts cash only in full.",
    });
    renderPage();

    expect(await screen.findByText(/library accepts cash only in full/)).toBeTruthy();
    expect(screen.getByText(/Outstanding balance/i)).toBeTruthy();
    expect(screen.getByText("Damaged book")).toBeTruthy();
    expect(screen.getByText("Algorithms")).toBeTruthy();
    expect(screen.getByText("Unpaid")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Date" })).toBeTruthy();
  });

  it("shows the clean all-clear banner, balance card with rule, and empty Fine history when balance is 0", async () => {
    getMyPenalties.mockResolvedValue({ fines: [], totalBalance: 0, message: "Please pay in cash at the library counter." });
    renderPage();

    expect(await screen.findByText("No unpaid fines")).toBeTruthy();
    expect(screen.getByText("Outstanding balance")).toBeTruthy();
    expect(screen.getByText(/No daily late fines/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Fine history" })).toBeTruthy();
    expect(screen.getByText("No fines yet.")).toBeTruthy();
    expect(screen.queryByText("Please pay in cash at the library counter.")).toBeNull();
  });

  it("shows a retryable error", async () => {
    getMyPenalties.mockRejectedValueOnce(new Error("Could not load penalties."))
      .mockResolvedValueOnce({ fines: [], totalBalance: 0, message: "Cash only." });
    renderPage();

    expect(await screen.findByText("Could not load penalties.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No fines yet.")).toBeTruthy();
    expect(getMyPenalties).toHaveBeenCalledTimes(2);
  });

  it("U1: shows Pay online and the fee breakdown", async () => {
    getMyPenalties.mockResolvedValue(onData());
    renderPage();

    expect(await screen.findByRole("button", { name: "Pay online" })).toBeTruthy();
    const note = screen.getByText(/online fee =/);
    expect(note.textContent).toContain("₱100.00");
    expect(note.textContent).toContain("₱13.00");
    expect(note.textContent).toContain("₱113.00");
  });

  it("U2: clicking redirects to the checkout and disables every Pay button meanwhile", async () => {
    getMyPenalties.mockResolvedValue(onData([onFine, { ...onFine, id: "penalty-2" }]));
    payOnline.mockReturnValue(new Promise(() => {}));
    renderPage();

    const buttons = await screen.findAllByRole("button", { name: "Pay online" });
    fireEvent.click(buttons[0]!);
    expect(payOnline).toHaveBeenCalledWith("penalty-1");
    await waitFor(() => {
      for (const b of screen.getAllByRole("button", { name: /Pay online/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
    });

    payOnline.mockResolvedValue({ checkoutUrl: "https://checkout-staging.xendit.co/abc", total: 113 });
    cleanup();
    renderPage();
    fireEvent.click((await screen.findAllByRole("button", { name: "Pay online" }))[0]!);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout-staging.xendit.co/abc"));
  });

  it("U3: cash-only when online is off or the fields are absent", async () => {
    getMyPenalties.mockResolvedValue({ fines: [penalty], totalBalance: 200, message: "Cash only.", onlinePayment: { enabled: false, feePercent: 0, feeFixed: 0 } });
    renderPage();
    expect(await screen.findByText("Penalties are settled in cash at the library counter.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pay online|Continue payment/ })).toBeNull();
    cleanup();
    getMyPenalties.mockResolvedValue({ fines: [penalty], totalBalance: 200, message: "Cash only." });
    renderPage();
    expect(await screen.findByText("Pay in cash at the library counter")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pay online|Continue payment/ })).toBeNull();
  });

  it("U4: a pending payment shows Continue payment", async () => {
    getMyPenalties.mockResolvedValue(onData([{ ...onFine, onlinePending: true }]));
    renderPage();
    expect(await screen.findByRole("button", { name: "Continue payment" })).toBeTruthy();
  });

  it("U5: a failed start shows the error, re-enables the button and does not redirect", async () => {
    getMyPenalties.mockResolvedValue(onData());
    payOnline.mockRejectedValue(new Error("Online payment is not available right now."));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Pay online" }));

    expect(await screen.findByText("Online payment is not available right now.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Pay online" }) as HTMLButtonElement).disabled).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it("U6: return flags show a note and are removed from the URL", async () => {
    getMyPenalties.mockResolvedValue(onData());
    renderPage("/app/penalties?payment=done");
    expect(await screen.findByText(/Checking your payment/)).toBeTruthy();
    expect(screen.getByText(/refresh this page in a minute/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(""));
    cleanup();
    renderPage("/app/penalties?payment=cancelled");
    expect(await screen.findByText(/Payment cancelled/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(""));
  });

  it("U7: paid fines appear under Fine history and say how they were paid", async () => {
    getMyPenalties.mockResolvedValue({
      ...onData([
        { ...penalty, id: "a", status: "PAID", paymentMethod: "Online" },
        { ...penalty, id: "b", status: "PAID", paymentMethod: "Cash" },
      ]),
      totalBalance: 0,
    });
    renderPage();
    expect(await screen.findByRole("heading", { name: "Fine history" })).toBeTruthy();
    expect(screen.getByText("Paid online")).toBeTruthy();
    expect(screen.getByText("Paid in cash")).toBeTruthy();
  });
  describe("return from Xendit", () => {
    const paid = { ...onFine, status: "PAID", paidAmount: 100, paidFee: 13, receiptNo: "PF60T1", paidAt: "2026-12-08T03:30:00.000Z", bookTitle: "1984" };
    const unpaid = { ...onFine, bookTitle: "1984" };
    const url = "/app/penalties?payment=done&fine=penalty-1";
    const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it("P1: already PAID shows the success card", async () => {
      getMyPenalties.mockResolvedValue(onData([paid]));
      renderPage(url);
      await tick(0);
      const card = screen.getByRole("heading", { name: /Payment successful/ }).closest("[role=status]")!;
      expect(card.textContent).toContain("₱113.00 paid online for “1984”");
      expect(card.textContent).toContain("Reference PF60T1");
      expect(card.textContent).toContain("Dec 8, 2026");
      expect(card.textContent).toContain("This fine no longer blocks borrowing.");
      expect(screen.queryByText(/Confirming/)).toBeNull();
      expect(screen.queryByText(/Checking your payment/)).toBeNull();
    });

    it("P2: UNPAID then PAID on the 2nd fetch", async () => {
      getMyPenalties.mockResolvedValueOnce(onData([unpaid])).mockResolvedValue(onData([paid]));
      renderPage(url);
      await tick(0);
      expect(screen.getByText(/Confirming your payment/)).toBeTruthy();
      expect(screen.getByRole("table")).toBeTruthy();
      await tick(3000);
      expect(screen.getByRole("heading", { name: /Payment successful/ })).toBeTruthy();
      expect(screen.queryByText(/Confirming/)).toBeNull();
      await tick(30000);
      expect(getMyPenalties).toHaveBeenCalledTimes(2);
    });

    it("P3: gives up after 10 re-fetches", async () => {
      getMyPenalties.mockResolvedValue(onData([unpaid]));
      renderPage(url);
      await tick(0);
      for (let i = 0; i < 12; i++) await tick(3000);
      expect(getMyPenalties).toHaveBeenCalledTimes(11);
      expect(screen.getByText(/haven't received confirmation from Xendit yet/)).toBeTruthy();
      expect(screen.queryByText(/Confirming/)).toBeNull();
      await tick(60000);
      expect(getMyPenalties).toHaveBeenCalledTimes(11);
    });

    it("P4: unmount stops polling", async () => {
      getMyPenalties.mockResolvedValue(onData([unpaid]));
      const view = renderPage(url);
      await tick(0);
      await tick(3000);
      expect(getMyPenalties).toHaveBeenCalledTimes(2);
      view.unmount();
      expect(vi.getTimerCount()).toBe(0);
      await tick(60000);
      expect(getMyPenalties).toHaveBeenCalledTimes(2);
    });

    it("P5: Done dismisses the card", async () => {
      getMyPenalties.mockResolvedValue(onData([paid]));
      renderPage(url);
      await tick(0);
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByText("Payment successful")).toBeNull();
    });

    it("P6: payment and fine are removed from the URL", async () => {
      getMyPenalties.mockResolvedValue(onData([paid]));
      renderPage(url);
      await tick(0);
      expect(screen.getByTestId("where").textContent).toBe("");
    });

    it("P7: done without a fine id keeps the old banner", async () => {
      getMyPenalties.mockResolvedValue(onData([unpaid]));
      renderPage("/app/penalties?payment=done");
      await tick(0);
      expect(screen.getByText(/Checking your payment/)).toBeTruthy();
      await tick(30000);
      expect(getMyPenalties).toHaveBeenCalledTimes(1);
    });
  });
});
