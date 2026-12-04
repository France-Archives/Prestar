import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/apiClient", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
}));

import { apiClient } from "@/services/apiClient";
import { cancelBorrowingRequestAsStaff, reviewBorrowingRequest } from "./librarianService";

beforeEach(() => vi.clearAllMocks());

describe("live librarian service", () => {
  it("submits request-review decisions to the Server contract", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { status: "Rejected" } });

    await expect(reviewBorrowingRequest("41", "reject", "Eligibility documents incomplete")).resolves.toBeUndefined();
    expect(apiClient.post).toHaveBeenCalledWith("/borrow-requests/41/review", {
      decision: "reject",
      remarks: "Eligibility documents incomplete",
    });
  });

  it("does not send a rejection without its required reason", async () => {
    await expect(reviewBorrowingRequest("41", "reject")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it("cancels a request as staff with a trimmed reason, and refuses a blank one", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { status: "Cancelled" } } });
    await cancelBorrowingRequestAsStaff("41", "  Copy damaged ");
    expect(apiClient.post).toHaveBeenCalledWith("/borrow-requests/41/staff-cancel", { reason: "Copy damaged" });

    vi.mocked(apiClient.post).mockClear();
    await expect(cancelBorrowingRequestAsStaff("41", " ")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(apiClient.post).not.toHaveBeenCalled();
  });
});
