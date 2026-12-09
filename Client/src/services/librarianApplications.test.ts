import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/apiClient", () => ({
  apiClient: { post: vi.fn(), get: vi.fn() },
  apiGet: vi.fn(),
  apiGetPage: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
}));

import { apiClient, apiGetPage } from "@/services/apiClient";
import { approveLibrarianApplication, listLibrarianApplications, rejectLibrarianApplication } from "@/services/adminService";
import { applyForLibrarian, getMyLibrarianApplication } from "@/services/authService";

const post = vi.mocked(apiClient.post);
const get = vi.mocked(apiClient.get);
const getPage = vi.mocked(apiGetPage);

const app = {
  id: "7", email: "rae@wmsu.edu.ph", firstName: "Rae", lastName: "Santos", studentNumber: "2021-0007", note: null, employeeNumber: null, status: "Pending",
  submittedAt: "2026-12-01T03:00:00Z", reviewedAt: null, reviewedBy: null, reason: null, roleCode: null, userId: null,
};
const reply = (data: unknown) => ({ data }) as never;

describe("librarian application services", () => {
  beforeEach(() => {
    post.mockReset();
    get.mockReset();
    getPage.mockReset();
  });

  it("sends the contract paths and bodies and parses good replies", async () => {
    const mine = { id: "3", status: "Pending", note: "hi", submittedAt: "2026-12-01T03:00:00Z", reviewReason: null, approvedRoleCode: null };
    post.mockResolvedValueOnce(reply({ data: mine }));
    expect((await applyForLibrarian("hi")).status).toBe("Pending");
    expect(post).toHaveBeenLastCalledWith("/me/librarian-application", { note: "hi" });
    post.mockResolvedValueOnce(reply({ data: mine }));
    await applyForLibrarian();
    expect(post).toHaveBeenLastCalledWith("/me/librarian-application", {});

    get.mockResolvedValueOnce(reply({ data: null }));
    expect(await getMyLibrarianApplication()).toBeNull();
    get.mockResolvedValueOnce(reply({ data: mine }));
    expect((await getMyLibrarianApplication())?.note).toBe("hi");
    expect(get).toHaveBeenLastCalledWith("/me/librarian-application");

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
    get.mockResolvedValueOnce(reply({ data: { id: "1", status: "Weird" } }));
    await expect(getMyLibrarianApplication()).rejects.toThrow();
    post.mockResolvedValueOnce(reply({ data: null }));
    await expect(applyForLibrarian()).rejects.toThrow();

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
