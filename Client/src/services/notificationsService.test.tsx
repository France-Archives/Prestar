// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotificationList from "@/features/notifications/components/NotificationList";

vi.mock("@/services/apiClient", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
}));

import { apiClient } from "@/services/apiClient";
import {
  getUnreadCount,
  listNotifications,
  markAllRead,
  markRead,
  notificationView,
} from "./notificationsService";

beforeEach(() => vi.clearAllMocks());

describe("live notification service", () => {
  it("keeps a notification of a type the client does not know, next to the others", async () => {
    const row = (id: number, type: string) => ({
      id, type, title: `Title ${id}`, message: "Details", relatedEntityType: null, relatedEntityId: null,
      readAt: null, createdAt: "2026-10-24T10:00:00.000Z",
    });
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { items: [row(1, "COR_APPROVED"), row(2, "SOMETHING_NEW"), row(3, "LOAN_OVERDUE")], total: 3, page: 1, pageSize: 10 },
    });
    const page = await listNotifications();
    expect(page.data.map((n) => n.type)).toEqual(["COR_APPROVED", "SOMETHING_NEW", "LOAN_OVERDUE"]);

    render(<MemoryRouter><NotificationList items={page.data} role="STUDENT" onRead={() => {}} /></MemoryRouter>);
    expect(screen.getByText("Title 1")).toBeTruthy();
    expect(screen.getByText("Title 2")).toBeTruthy();
    expect(screen.getByText("Title 3")).toBeTruthy();
  });

  it("loads librarian-application notices, and a notice about something unknown shows without a link", async () => {
    const row = (id: number, type: string, relatedEntityType: string | null) => ({
      id, type, title: `Title ${id}`, message: "Details", relatedEntityType, relatedEntityId: 9,
      readAt: null, createdAt: "2026-12-09T10:00:00.000Z",
    });
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        items: [
          row(1, "LIBRARIAN_APPLICATION_APPROVED", "LIBRARIAN_APPLICATION"),
          row(2, "SOMETHING_NEW", "SOMETHING_UNKNOWN"),
          row(3, "COR_APPROVED", "STUDENT_VERIFICATION"),
        ],
        total: 3, page: 1, pageSize: 10,
      },
    });
    const page = await listNotifications();
    expect(page.data.map((n) => [n.relatedEntityType, n.relatedEntityId])).toEqual([
      ["LIBRARIAN_APPLICATION", "9"], [null, null], ["STUDENT_VERIFICATION", "9"],
    ]);
  });

  it("maps the Server notification page and forwards paging filters", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        items: [{
          id: 41,
          type: "COR_APPROVED",
          title: "COR approved",
          message: "Your COR was approved.",
          relatedEntityType: "STUDENT_VERIFICATION",
          relatedEntityId: 12,
          readAt: null,
          createdAt: "2026-10-24T10:00:00.000Z",
        }],
        total: 1,
        page: 2,
        pageSize: 10,
        totalPages: 1,
      },
    });

    await expect(listNotifications({ page: 2, pageSize: 10, unreadOnly: true })).resolves.toEqual({
      data: [{
        id: "41",
        type: "COR_APPROVED",
        title: "COR approved",
        message: "Your COR was approved.",
        relatedEntityType: "STUDENT_VERIFICATION",
        relatedEntityId: "12",
        readAt: null,
        createdAt: "2026-10-24T10:00:00.000Z",
      }],
      meta: { total: 1, page: 2, pageSize: 10 },
    });
    expect(apiClient.get).toHaveBeenCalledWith("/notifications", {
      params: { page: 2, pageSize: 10, unreadOnly: true },
    });
  });

  it("returns the live unread count", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { unreadCount: 3 } });
    await expect(getUnreadCount()).resolves.toBe(3);
    expect(apiClient.get).toHaveBeenCalledWith("/notifications/unread-count", { params: { view: undefined } });
  });

  it("maps the notification returned by markRead", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: {
        id: "41",
        type: "COR_APPROVED",
        title: "COR approved",
        message: "Your COR was approved.",
        relatedEntityType: "STUDENT_VERIFICATION",
        relatedEntityId: "12",
        readAt: "2026-10-24T10:05:00.000Z",
        createdAt: "2026-10-24T10:00:00.000Z",
      },
    });

    await expect(markRead("41")).resolves.toEqual({
      id: "41",
      type: "COR_APPROVED",
      title: "COR approved",
      message: "Your COR was approved.",
      relatedEntityType: "STUDENT_VERIFICATION",
      relatedEntityId: "12",
      readAt: "2026-10-24T10:05:00.000Z",
      createdAt: "2026-10-24T10:00:00.000Z",
    });
    expect(apiClient.post).toHaveBeenCalledWith("/notifications/41/read");
  });

  it("posts mark-all-read and ignores the response body", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { message: "All notifications marked as read." } });
    await expect(markAllRead()).resolves.toBeUndefined();
    expect(apiClient.post).toHaveBeenCalledWith("/notifications/read-all", undefined, { params: { view: undefined } });
  });

  it("normalizes live request errors through toApiError", async () => {
    vi.mocked(apiClient.get).mockRejectedValue(new Error("request failed"));
    await expect(getUnreadCount()).rejects.toMatchObject({ code: "UNKNOWN", message: "request failed" });
  });
});

describe("notification views", () => {
  it("only a student-and-staff account splits its notifications, by the role it is using", () => {
    expect(notificationView(["STUDENT", "LIBRARIAN"], "STUDENT")).toBe("student");
    expect(notificationView(["STUDENT", "LIBRARIAN"], "LIBRARIAN")).toBe("staff");
    expect(notificationView(["STUDENT", "ADMIN"], "ADMIN")).toBe("staff");
    expect(notificationView(["STUDENT"], "STUDENT")).toBeUndefined();
    expect(notificationView(["LIBRARIAN"], "LIBRARIAN")).toBeUndefined();
    expect(notificationView(["LIBRARIAN", "ADMIN"], "ADMIN")).toBeUndefined();
  });

  it("sends the view with the list, the unread count and mark-all-read", async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, pageSize: 5 } });
    await listNotifications({ page: 1, pageSize: 5, view: "staff" });
    expect(vi.mocked(apiClient.get).mock.lastCall?.[1]?.params).toMatchObject({ view: "staff" });
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { unreadCount: 0 } });
    await getUnreadCount("staff");
    expect(vi.mocked(apiClient.get).mock.lastCall?.[1]).toEqual({ params: { view: "staff" } });
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { message: "ok" } });
    await markAllRead("student");
    expect(vi.mocked(apiClient.post).mock.lastCall?.[2]).toEqual({ params: { view: "student" } });
  });
});
