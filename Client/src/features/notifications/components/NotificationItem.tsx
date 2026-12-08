import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import type { NotificationItem as Item, UserRole } from "@/types";
import { formatDate } from "@/utils/formatDate";
import { getNotificationLink, getNotificationPresentation } from "./notificationPresentation";
import "@/components/feedback/AttentionBanner.css";

function relativeTime(value: string): string {
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return formatDate(value);
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const absoluteSeconds = Math.abs(seconds);
  if (absoluteSeconds < 60) return seconds < 0 ? "in a few seconds" : "Just now";
  const units: [number, string, string][] = [
    [60, "sec", "secs"],
    [60 * 60, "min", "min"],
    [24 * 60 * 60, "hr", "hrs"],
    [7 * 24 * 60 * 60, "day", "days"],
  ];
  let amount = Math.abs(seconds);
  let unit = "sec";
  let plural = "secs";
  for (const [limit, nextUnit, nextPlural] of units) {
    if (absoluteSeconds < limit) break;
    amount = Math.round(absoluteSeconds / limit);
    unit = nextUnit;
    plural = nextPlural;
  }
  if (absoluteSeconds >= 7 * 24 * 60 * 60) return formatDate(value);
  const label = `${amount} ${amount === 1 ? unit.replace(/s$/, "") : plural}`;
  return seconds < 0 ? `in ${label}` : `${label} ago`;
}

interface NotificationItemProps {
  item: Item;
  role: UserRole;
  onRead: (id: string) => void;
  readBusy?: boolean;
}

export default function NotificationItem({ item, role, onRead, readBusy = false }: NotificationItemProps) {
  const unread = item.readAt === null;
  const link = getNotificationLink(item, role);
  const presentation = getNotificationPresentation(item.type);
  const Icon = presentation.icon;
  const highlightLevel = unread && presentation.attentionLevel !== "info" ? presentation.attentionLevel : null;
  const levelClass = highlightLevel ? ` notification-item--${highlightLevel}` : "";

  return (
    <li className={`notification-item${unread ? " is-unread" : ""}${levelClass}`}>
      <span className="notification-item__icon" aria-hidden="true"><Icon size={20} /></span>
      <div className="notification-item__content">
        <div className="notification-item__heading">
          <h3 className="notification-item__title">
            {unread && <span className="notification-item__unread-dot" aria-label="Unread" />}
            {highlightLevel && (
              <span className={`notification-item__level-tag notification-item__level-tag--${highlightLevel}`}>
                {highlightLevel === "urgent" ? "Action required" : "Needs attention"}
              </span>
            )}
            {item.title}
          </h3>
          <time className="notification-item__time" dateTime={item.createdAt} title={formatDate(item.createdAt)}>
            {relativeTime(item.createdAt)}
          </time>
        </div>
        <p className="notification-item__message">{item.message}</p>
      </div>
      <div className="notification-item__actions">
        {link && (
          <Link
            to={link}
            className={`btn btn-sm ${highlightLevel === "urgent" ? "btn-danger" : highlightLevel === "warning" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => unread && onRead(item.id)}
          >
            {highlightLevel && presentation.actionLabel ? presentation.actionLabel : "View"}
          </Link>
        )}
        {unread && (
          <button
            type="button"
            className="notification-item__read"
            onClick={() => onRead(item.id)}
            disabled={readBusy}
            aria-label="Mark notification as read"
            title={readBusy ? "Marking as read" : "Mark as read"}
          >
            <Check size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
}
