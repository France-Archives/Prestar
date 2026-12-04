import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/apiClient", () => ({ apiClient: {}, apiGet: vi.fn(), apiPost: vi.fn() }));

import { apiGet, apiPost } from "@/services/apiClient";
import { liftSuspension, listSuspensions, suspendStudent } from "./adminService";

beforeEach(() => vi.clearAllMocks());

describe("admin suspensions", () => {
  it("lists all active suspensions, or one student's", async () => {
    vi.mocked(apiGet).mockResolvedValue([]);
    await listSuspensions();
    expect(apiGet).toHaveBeenLastCalledWith("/admin/suspensions");
    await listSuspensions("7");
    expect(apiGet).toHaveBeenLastCalledWith("/admin/users/7/suspensions");
  });

  it("suspends with a trimmed reason and an optional end date", async () => {
    vi.mocked(apiPost).mockResolvedValue({ id: "1" });
    await suspendStudent("7", { reason: " Late returns ", endDate: "2026-12-20" });
    expect(apiPost).toHaveBeenLastCalledWith("/admin/users/7/suspensions", { reason: "Late returns", endDate: "2026-12-20" });
    await suspendStudent("7", { reason: "No end" });
    expect(apiPost).toHaveBeenLastCalledWith("/admin/users/7/suspensions", { reason: "No end" });
  });

  it("refuses a blank reason without calling the Server", async () => {
    await expect(suspendStudent("7", { reason: "  " })).rejects.toBeTruthy();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("lifts a suspension", async () => {
    vi.mocked(apiPost).mockResolvedValue({ id: "3", status: "LIFTED" });
    await liftSuspension("3");
    expect(apiPost).toHaveBeenCalledWith("/admin/suspensions/3/lift");
  });
});
