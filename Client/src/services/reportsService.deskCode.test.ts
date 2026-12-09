import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("@/services/apiClient", () => ({ apiGet }));

import { getDeskCode } from "./reportsService";

beforeEach(() => apiGet.mockReset().mockResolvedValue({ code: "AB-123456", refreshAt: "x" }));

describe("getDeskCode", () => {
  it("sends no query for a plain code", async () => {
    await getDeskCode();
    expect(apiGet).toHaveBeenCalledWith("/me/desk-code", undefined);
  });
  it("sends requests=<ids> only when ids are given", async () => {
    await getDeskCode(["12", "15"]);
    expect(apiGet).toHaveBeenCalledWith("/me/desk-code", { requests: "12,15" });
  });
});
