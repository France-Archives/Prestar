import { Bell } from "lucide-react";
import EmptyState from "@/components/feedback/EmptyState";
import type { NotificationItem as Item, UserRole } from "@/types";
import NotificationItem from "./NotificationItem";
import { getNotificationPresentation } from "./notificationPresentation";

interface NotificationListProps {
  items: Item[];
  role: UserRole;
  onRead: (id: string) => void;
  busyIds?: Set<string>;
}

export default function NotificationList({ items, role, onRead, busyIds = new Set() }: NotificationListProps) {
  if (items.length === 0) return <EmptyState icon={<Bell />} title="You're all caught up" text="New updates about your requests and loans appear here." />;

  const actionRequired: Item[] = [];
  const routine: Item[] = [];

  for (const item of items) {
    const level = getNotificationPresentation(item.type).attentionLevel;
    if (item.readAt === null && (level === "urgent" || level === "warning")) {
      actionRequired.push(item);
    } else {
      routine.push(item);
    }
  }

  // Sort urgent unread notifications ahead of warning unread notifications.
  actionRequired.sort((a, b) => {
    const aUrgent = getNotificationPresentation(a.type).attentionLevel === "urgent" ? 0 : 1;
    const bUrgent = getNotificationPresentation(b.type).attentionLevel === "urgent" ? 0 : 1;
    return aUrgent - bUrgent;
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map<string, Item[]>();
  for (const item of routine) {
    const created = new Date(item.createdAt);
    const day = new Date(created);
    day.setHours(0, 0, 0, 0);
    const key = Number.isNaN(created.getTime()) || day < yesterday ? "Earlier" : day < today ? "Yesterday" : "Today";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const order = ["Today", "Yesterday", "Earlier"];

  return (
    <div className="notification-list">
      {actionRequired.length > 0 && (
        <section className="notification-group" aria-label="Needs your attention">
          <h2 className="notification-group__title">Needs your attention</h2>
          <ul className="notification-items">
            {actionRequired.map((item) => (
              <NotificationItem key={item.id} item={item} role={role} onRead={onRead} readBusy={busyIds.has(item.id)} />
            ))}
          </ul>
        </section>
      )}
      {order.map((group) => {
        const groupedItems = groups.get(group);
        if (!groupedItems?.length) return null;
        return (
          <section className="notification-group" key={group} aria-label={group}>
            <h2 className="notification-group__title">{group}</h2>
            <ul className="notification-items">
              {groupedItems.map((item) => (
                <NotificationItem key={item.id} item={item} role={role} onRead={onRead} readBusy={busyIds.has(item.id)} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
