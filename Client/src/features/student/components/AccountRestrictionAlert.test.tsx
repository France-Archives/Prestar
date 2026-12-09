// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { describeError, toApiError } from "@/utils/errors";
import AccountRestrictionAlert from "./AccountRestrictionAlert";

describe("AccountRestrictionAlert", () => {
  it("shows a suspension's end date and reason", () => {
    render(<AccountRestrictionAlert accountStatus="ACTIVE" suspension={{ reason: "Damaged a book", startDate: "2026-12-01", endDate: "2027-01-15" }} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Your account is suspended until Jan 15, 2027. Reason: Damaged a book. You can browse and see your history, but you can't borrow, reserve or renew.",
    );
  });

  it("says an open-ended suspension lasts until the library lifts it", () => {
    render(<AccountRestrictionAlert accountStatus="ACTIVE" suspension={{ reason: "Unpaid fees.", startDate: "2026-12-01", endDate: null }} />);
    expect(screen.getByRole("status").textContent).toContain("suspended until the library lifts it. Reason: Unpaid fees. You can browse");
  });

  it("explains a deactivated account", () => {
    render(<AccountRestrictionAlert accountStatus="DISABLED" suspension={null} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Your account is deactivated. You can browse and see your history, but you can't borrow, reserve or renew. Contact the library to reactivate it.",
    );
  });

  it("shows nothing for an active account", () => {
    const { container } = render(<AccountRestrictionAlert accountStatus="ACTIVE" suspension={null} />);
    expect(container.textContent).toBe("");
  });
});

describe("borrow, reserve and renew refusals keep the server's message", () => {
  const refusal = (data: unknown) => ({ isAxiosError: true, response: { status: 403, data } });
  const message = "Borrow request rejected: Your account is suspended until Jan 15, 2027: Damaged a book.";
  // describeError drops the "Borrow request rejected:" prefix (teammates' change); the reason itself is kept.
  const shown = "Your account is suspended until Jan 15, 2027: Damaged a book.";

  it.each([
    ["borrow / renew", { code: "ACTIVE_SUSPENSION", message, error: message }],
    ["reserve", { message }],
  ])("%s", (_, data) => {
    expect(describeError(toApiError(refusal(data)))).toBe(shown);
  });
});
