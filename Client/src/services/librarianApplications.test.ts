import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/apiClient", () => ({
  apiClient: { post: vi.fn() },
  apiGet: vi.fn(),
  apiGetPage: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
}));

import { apiClient, apiGetPage } from "@/services/apiClient";
import { approveLibrarianApplication, listLibrarianApplications, rejectLibrarianApplication } from "@/services/adminService";
import { applyAsLibrarian, resendLibrarianApplicationCode, verifyLibrarianApplication } from "@/services/authService";

const post = vi.mocked(apiClient.post);
const getPage = vi.mocked(apiGetPage);

const app = {
  id: "7", email: "rae@wmsu.edu.ph", firstName: "Rae", lastName: "Santos", employeeNumber: "E-100", status: "Pending",
  submittedAt: "2026-12-01T03:00:00Z", reviewedAt: null, reviewedBy: null, reason: null, roleCode: null, userId: null,
};
const reply = (data: unknown) => ({ data }) as never;

describe("librarian application services", () => {
  beforeEach(() => {
    post.mockReset();
    getPage.mockReset();
  });

  it("sends the contract paths and bodies and parses good replies", async () => {
    post.mockResolvedValueOnce(reply({ message: "ok", email: "rae@wmsu.edu.ph", cooldownSeconds: 120 }));
    const body = { firstName: "Rae", lastName: "Santos", email: "rae@wmsu.edu.ph", employeeNumber: "E-100", password: "x" };
    expect(await applyAsLibrarian(body)).toEqual({ message: "ok", email: "rae@wmsu.edu.ph", cooldownSeconds: 120 });
    expect(post).toHaveBeenLastCalledWith("/auth/librarian-applications", body);

    post.mockResolvedValueOnce(reply({ message: "Application sent." }));
    await verifyLibrarianApplication({ email: "a@wmsu.edu.ph", code: "123456" });
    expect(post).toHaveBeenLastCalledWith("/auth/librarian-applications/verify", { email: "a@wmsu.edu.ph", code: "123456" });

    post.mockResolvedValueOnce(reply({ message: "ok", cooldownSeconds: 120 }));
    await resendLibrarianApplicationCode("a@wmsu.edu.ph");
    expect(post).toHaveBeenLastCalledWith("/auth/librarian-applications/resend", { email: "a@wmsu.edu.ph" });

    getPage.mockResolvedValueOnce({ data: [app], meta: { page: 1, pageSize: 20, total: 1 } } as never);
    expect((await listLibrarianApplications("Pending", 2)).data[0].id).toBe("7");
    expect(getPage).toHaveBeenLastCalledWith("/admin/librarian-applications", { status: "Pending", page: 2, pageSize: 20 });

    post.mockResolvedValueOnce(reply({ data: { ...app, status: "Approved" }, emailSent: false }));
    expect((await approveLibrarianApplication("7", "LIBRARIAN_FULL")).emailSent).toBe(false);
    expect(post).toHaveBeenLastCalledWith("/admin/librarian-applications/7/approve", { roleCode: "LIBRARIAN_FULL" });

    post.mockResolvedValueOnce(reply({ data: { ...app, status: "Rejected" }, emailSent: true }));
    await rejectLibrarianApplication("7", "No ID");
    expect(post).toHaveBeenLastCalledWith("/admin/librarian-applications/7/reject", { reason: "No ID" });
  });

  // CA8
  it("rejects malformed server data", async () => {
    post.mockResolvedValueOnce(reply({ message: "ok" }));
    await expect(applyAsLibrarian({ firstName: "a", lastName: "b", email: "c", employeeNumber: "d", password: "e" })).rejects.toThrow();
    post.mockResolvedValueOnce(reply({}));
    await expect(verifyLibrarianApplication({ email: "a", code: "1" })).rejects.toThrow();
    post.mockResolvedValueOnce(reply({ message: "ok", cooldownSeconds: "120" }));
    await expect(resendLibrarianApplicationCode("a")).rejects.toThrow();

    getPage.mockResolvedValueOnce({ data: [{ ...app, status: "Weird" }], meta: { page: 1, pageSize: 20, total: 1 } } as never);
    await expect(listLibrarianApplications("all", 1)).rejects.toThrow(/invalid librarian application/);
    getPage.mockResolvedValueOnce({ data: [{ ...app, reviewedBy: { id: 1 } }], meta: { page: 1, pageSize: 20, total: 1 } } as never);
    await expect(listLibrarianApplications("all", 1)).rejects.toThrow();
    getPage.mockResolvedValueOnce({ data: "nope", meta: {} } as never);
    await expect(listLibrarianApplications("all", 1)).rejects.toThrow();

    post.mockResolvedValueOnce(reply({ data: app }));
    await expect(approveLibrarianApplication("7", "LIBRARIAN_FULL")).rejects.toThrow();
    post.mockResolvedValueOnce(reply({ data: { ...app, email: 5 }, emailSent: true }));
    await expect(rejectLibrarianApplication("7", "x")).rejects.toThrow();
  });
});
