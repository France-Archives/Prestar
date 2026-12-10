import {
  RELATED_ENTITY_TYPES,
  type NotificationItem,
  type NotificationType,
  type PageParams,
  type Paginated,
  type RelatedEntityType,
  type UUID,
  type UserRole,
} from "@/types";
import { apiClient } from "@/services/apiClient";
import { ApiError, toApiError } from "@/utils/errors";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mapNotification(value: unknown): NotificationItem {
  if (!isRecord(value)
    || (typeof value.id !== "string" && typeof value.id !== "number")
    // Any type string is accepted: the server keeps adding types, and an unknown one is shown generically.
    || typeof value.type !== "string" || !value.type.trim()
    || typeof value.title !== "string" || !value.title.trim()
    || typeof value.message !== "string" || !value.message.trim()
    || (value.relatedEntityType !== null && typeof value.relatedEntityType !== "string")
    || (value.relatedEntityId !== null && typeof value.relatedEntityId !== "string" && typeof value.relatedEntityId !== "number")
    || (value.readAt !== null && typeof value.readAt !== "string")
    || typeof value.createdAt !== "string" || !value.createdAt.trim()) {
    throw new ApiError("UNKNOWN", "The Server returned an invalid notification.");
  }
  const known = RELATED_ENTITY_TYPES.includes(value.relatedEntityType as RelatedEntityType);
  return {
    id: String(value.id),
    type: value.type as NotificationType,
    title: value.title,
    message: value.message,
    // An entity type this app doesn't know yet is dropped, so the notice shows without a link instead of breaking the list.
    relatedEntityType: known ? value.relatedEntityType as RelatedEntityType : null,
    relatedEntityId: !known || value.relatedEntityId === null ? null : String(value.relatedEntityId),
    readAt: value.readAt,
    createdAt: value.createdAt,
  };
}

export type NotificationView = "student" | "staff";

/** Only an account that is both student and staff splits its notifications; any other account sees them all. */
export function notificationView(accountTypes: readonly UserRole[], activeRole: UserRole | null): NotificationView | undefined {
  if (!activeRole || !accountTypes.includes("STUDENT") || !accountTypes.some((t) => t !== "STUDENT")) return undefined;
  return activeRole === "STUDENT" ? "student" : "staff";
}

/** List notifications for the signed-in user. */
export async function listNotifications(params: PageParams & { unreadOnly?: boolean; view?: NotificationView } = {}): Promise<Paginated<NotificationItem>> {
  try {
    const response = await apiClient.get<unknown>("/notifications", {
      params: {
        page: params.page,
        pageSize: params.pageSize,
        unreadOnly: params.unreadOnly,
        view: params.view,
      },
    });
    const page = response.data;
    if (!isRecord(page)
      || !Array.isArray(page.items)
      || !Number.isInteger(page.total)
      || !Number.isInteger(page.page)
      || !Number.isInteger(page.pageSize)
      || (page.total as number) < 0
      || (page.page as number) < 1
      || (page.pageSize as number) < 1) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid notification list.");
    }
    return {
      data: page.items.map(mapNotification),
      meta: { total: page.total as number, page: page.page as number, pageSize: page.pageSize as number },
    };
  } catch (error) {
    throw toApiError(error);
  }
}

/** Count unread notifications for the signed-in user. */
export async function getUnreadCount(view?: NotificationView): Promise<number> {
  try {
    const response = await apiClient.get<unknown>("/notifications/unread-count", { params: { view } });
    if (!isRecord(response.data) || !Number.isInteger(response.data.unreadCount) || (response.data.unreadCount as number) < 0) {
      throw new ApiError("UNKNOWN", "The Server returned an invalid unread notification count.");
    }
    return response.data.unreadCount as number;
  } catch (error) {
    throw toApiError(error);
  }
}

/** Mark one notification as read. */
export async function markRead(notificationId: UUID): Promise<NotificationItem> {
  try {
    const response = await apiClient.post<unknown>(`/notifications/${encodeURIComponent(notificationId)}/read`);
    return mapNotification(response.data);
  } catch (error) {
    throw toApiError(error);
  }
}

/** Mark all notifications as read. */
export async function markAllRead(view?: NotificationView): Promise<void> {
  try {
    const response = await apiClient.post<unknown>("/notifications/read-all", undefined, { params: { view } });
    if (!isRecord(response.data) || typeof response.data.message !== "string") {
      throw new ApiError("UNKNOWN", "The Server returned an invalid mark-read response.");
    }
  } catch (error) {
    throw toApiError(error);
  }
}