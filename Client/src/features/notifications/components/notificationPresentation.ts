import {
  Bell,
  BookOpen,
  CalendarClock,
  CircleCheck,
  CircleX,
  Clock3,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import type { NotificationItem, UserRole } from "@/types";

export type NotificationTone = "success" | "info" | "warning" | "danger";
export type NotificationAttentionLevel = "urgent" | "warning" | "info";

interface NotificationPresentation {
  icon: LucideIcon;
  tone: NotificationTone;
  attentionLevel: NotificationAttentionLevel;
  actionLabel?: string;
  badge?: string;
}

const PRESENTATION: Record<string, NotificationPresentation> = {
  COR_SUBMITTED: { icon: BookOpen, tone: "info", attentionLevel: "info", actionLabel: "View COR" },
  COR_APPROVED: { icon: CircleCheck, tone: "success", attentionLevel: "info", actionLabel: "View COR" },
  COR_REJECTED: { icon: CircleX, tone: "danger", attentionLevel: "urgent", actionLabel: "Update COR" },
  BORROW_REQUEST_APPROVED: { icon: BookOpen, tone: "success", attentionLevel: "info", badge: "Ready to pick up", actionLabel: "View request" },
  BORROW_REQUEST_REJECTED: { icon: CircleX, tone: "danger", attentionLevel: "urgent", actionLabel: "View request" },
  BORROW_REQUEST_EXPIRED: { icon: Clock3, tone: "warning", attentionLevel: "warning", actionLabel: "View requests" },
  BORROW_REQUEST_CANCELLED: { icon: CircleX, tone: "danger", attentionLevel: "info", actionLabel: "View requests" },
  HANDOVER_REJECTED: { icon: CircleX, tone: "danger", attentionLevel: "urgent", actionLabel: "View request" },
  RESERVATION_CONFIRMED: { icon: CalendarClock, tone: "info", attentionLevel: "info", actionLabel: "View waiting list" },
  RESERVATION_OFFERED: { icon: CalendarClock, tone: "success", attentionLevel: "warning", badge: "Ready to pick up", actionLabel: "Claim copy" },
  RESERVATION_REMINDER: { icon: CalendarClock, tone: "warning", attentionLevel: "warning", actionLabel: "View waiting list" },
  RESERVATION_EXPIRED: { icon: CalendarClock, tone: "danger", attentionLevel: "urgent", actionLabel: "View waiting list" },
  RESERVATION_SKIPPED: { icon: CalendarClock, tone: "warning", attentionLevel: "warning", actionLabel: "View waiting list" },
  LOAN_ISSUED: { icon: BookOpen, tone: "success", attentionLevel: "info", actionLabel: "View loan" },
  DUE_SOON: { icon: CalendarClock, tone: "warning", attentionLevel: "warning", actionLabel: "View loan" },
  LOAN_OVERDUE: { icon: Clock3, tone: "danger", attentionLevel: "urgent", actionLabel: "Return book" },
  PICKUP_REMINDER: { icon: CalendarClock, tone: "warning", attentionLevel: "warning", actionLabel: "View pickup" },
  OVERDUE_RESTRICTION: { icon: CircleX, tone: "danger", attentionLevel: "urgent", actionLabel: "Return book" },
  LOAN_RETURNED: { icon: CircleCheck, tone: "success", attentionLevel: "info", actionLabel: "View history" },
  RENEWAL_APPROVED: { icon: CircleCheck, tone: "success", attentionLevel: "info", actionLabel: "View extensions" },
  RENEWAL_REJECTED: { icon: CircleX, tone: "danger", attentionLevel: "urgent", actionLabel: "View extensions" },
  FINE_RECORDED: { icon: WalletCards, tone: "danger", attentionLevel: "urgent", actionLabel: "Pay fine" },
  FINE_ASSESSED: { icon: WalletCards, tone: "danger", attentionLevel: "urgent", actionLabel: "Pay fine" },
  FINE_PAYMENT_RECORDED: { icon: WalletCards, tone: "success", attentionLevel: "info", actionLabel: "View fines" },
  FINE_WAIVED: { icon: WalletCards, tone: "info", attentionLevel: "info", actionLabel: "View fines" },
  ACCOUNT_SUSPENDED: { icon: CircleX, tone: "danger", attentionLevel: "urgent", actionLabel: "View profile" },
  ACCOUNT_REACTIVATED: { icon: CircleCheck, tone: "success", attentionLevel: "info", actionLabel: "View profile" },
  EMAIL_VERIFICATION_REQUIRED: { icon: Bell, tone: "warning", attentionLevel: "warning", actionLabel: "Verify email" },
  EMAIL_VERIFIED: { icon: CircleCheck, tone: "success", attentionLevel: "info" },
  LIBRARIAN_APPLICATION_SUBMITTED: { icon: Bell, tone: "info", attentionLevel: "info", actionLabel: "Review application" },
  LIBRARIAN_APPLICATION_APPROVED: { icon: CircleCheck, tone: "success", attentionLevel: "info", actionLabel: "View application" },
  LIBRARIAN_APPLICATION_REJECTED: { icon: CircleX, tone: "danger", attentionLevel: "info", actionLabel: "View application" },
  GENERAL: { icon: Bell, tone: "info", attentionLevel: "info" },
};

export function getNotificationPresentation(type: string): NotificationPresentation {
  return PRESENTATION[type] ?? { icon: Bell, tone: "info", attentionLevel: "info" };
}

export function getNotificationLink(item: Pick<NotificationItem, "type" | "relatedEntityType" | "relatedEntityId">, role: UserRole): string | null {
  if (item.type === "LIBRARIAN_APPLICATION_SUBMITTED" && role === "ADMIN") return ROUTES.admin.librarianApplications;
  if (item.type === "LIBRARIAN_APPLICATION_APPROVED" || item.type === "LIBRARIAN_APPLICATION_REJECTED") return ROUTES.student.applyLibrarian;
  if (role !== "STUDENT") {
    return item.relatedEntityType === "STUDENT_VERIFICATION" ? ROUTES.staff.corReview : null;
  }

  switch (item.type) {
    case "BORROW_REQUEST_APPROVED":
    case "BORROW_REQUEST_REJECTED":
    case "BORROW_REQUEST_EXPIRED":
    case "BORROW_REQUEST_CANCELLED":
    case "HANDOVER_REJECTED":
      return `${ROUTES.student.borrowings}?tab=requests`;
    case "LOAN_ISSUED":
      return `${ROUTES.student.borrowings}?tab=loans`;
    case "RESERVATION_CONFIRMED":
    case "RESERVATION_OFFERED":
    case "RESERVATION_REMINDER":
    case "RESERVATION_EXPIRED":
    case "RESERVATION_SKIPPED":
      return item.relatedEntityId
        ? `${ROUTES.student.borrowings}?tab=waiting&reservationId=${encodeURIComponent(item.relatedEntityId)}`
        : `${ROUTES.student.borrowings}?tab=waiting`;
    case "FINE_ASSESSED":
    case "FINE_RECORDED":
    case "FINE_PAYMENT_RECORDED":
    case "FINE_WAIVED":
      return ROUTES.student.penalties;
    case "COR_SUBMITTED":
    case "COR_APPROVED":
    case "COR_REJECTED":
      return ROUTES.student.cor;
    case "RENEWAL_APPROVED":
    case "RENEWAL_REJECTED":
      return `${ROUTES.student.borrowings}?tab=renewals`;
    case "DUE_SOON":
    case "LOAN_OVERDUE":
    case "PICKUP_REMINDER":
    case "OVERDUE_RESTRICTION":
      return `${ROUTES.student.borrowings}?tab=loans`;
    case "LOAN_RETURNED":
      return `${ROUTES.student.borrowings}?tab=history`;
    case "EMAIL_VERIFIED":
    case "EMAIL_VERIFICATION_REQUIRED":
    case "ACCOUNT_SUSPENDED":
    case "ACCOUNT_REACTIVATED":
      return ROUTES.student.profile;
    default:
      if (item.relatedEntityType === "BORROWING_REQUEST") return `${ROUTES.student.borrowings}?tab=requests`;
      if (item.relatedEntityType === "LOAN") return `${ROUTES.student.borrowings}?tab=loans`;
      if (item.relatedEntityType === "RESERVATION") {
        return item.relatedEntityId
          ? `${ROUTES.student.borrowings}?tab=waiting&reservationId=${encodeURIComponent(item.relatedEntityId)}`
          : `${ROUTES.student.borrowings}?tab=waiting`;
      }
      if (item.relatedEntityType === "STUDENT_VERIFICATION") return ROUTES.student.cor;
      if (item.relatedEntityType === "USER") return ROUTES.student.profile;
      return null;
  }
}
