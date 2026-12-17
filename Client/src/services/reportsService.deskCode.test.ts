import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("@/services/apiClient", () => ({ apiGet }));

import { getDeskCode } from "./reportsService";

beforeEach(() => apiGet.mockReset().mockResolvedValue({ code: "AB-123456", refreshAt: "x" }));

describe("getDeskCode", () => {
  it("asks for a pickup code with requests=<ids>", async () => {
    await getDeskCode("requests", ["12", "15"]);
    expect(apiGet).toHaveBeenCalledWith("/me/desk-code", { requests: "12,15" });
  });
  it("asks for a return code with loans=<ids>", async () => {
    await getDeskCode("loans", ["5"]);
    expect(apiGet).toHaveBeenCalledWith("/me/desk-code", { loans: "5" });
  });
});
