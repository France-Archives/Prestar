import AttentionBanner from "@/components/feedback/AttentionBanner";
import { ROUTES } from "@/app/routeConfig";
import type { Loan } from "@/types";
import { daysUntil, formatDate } from "@/utils/formatDate";

// Display only. The backend decides the real restriction (more than 3 calendar days overdue blocks new borrowing).
type DashboardLoan = Pick<Loan, "id" | "bookTitle" | "status" | "dueAt">;

export default function DueDateAlert({ loans, showAction = false }: { loans: DashboardLoan[]; showAction?: boolean }) {
  const active = loans.filter((l) => l.status === "ACTIVE");
  const overdue = active.filter((l) => daysUntil(l.dueAt) < 0);
  const restricted = overdue.filter((l) => -daysUntil(l.dueAt) > 3);
  const soon = active.filter((l) => {
    const d = daysUntil(l.dueAt);
    return d >= 0 && d <= 2;
  });

  if (!overdue.length && !soon.length) return null;

  const loansRoute = `${ROUTES.student.borrowings}?tab=loans`;

  return (
    <div className="stack" style={{ gap: 10 }}>
      {restricted.length > 0 && (
        <AttentionBanner
          level="urgent"
          title={restricted.length === 1 ? "Overdue book — borrowing blocked" : `${restricted.length} overdue books — borrowing blocked`}
          actionLabel={showAction ? "Return book" : undefined}
          actionTo={showAction ? loansRoute : undefined}
        >
          {restricted.length === 1 ? "A loan is" : `${restricted.length} loans are`} more than 3 days overdue. New borrowing, reservations, and renewals are blocked until you return {restricted.length === 1 ? "it" : "them"} at the library desk.
        </AttentionBanner>
      )}
      {overdue.filter((l) => !restricted.includes(l)).map((l) => {
        const lateDays = -daysUntil(l.dueAt);
        return (
          <AttentionBanner
            key={l.id}
            level="urgent"
            title={`${l.bookTitle} is ${lateDays} ${lateDays === 1 ? "day" : "days"} overdue`}
            actionLabel={showAction ? "Return book" : undefined}
            actionTo={showAction ? loansRoute : undefined}
          >
            Due {formatDate(l.dueAt)}. You are inside the 3-day grace period — return it at the library desk soon.
          </AttentionBanner>
        );
      })}
      {soon.map((l) => {
        const left = daysUntil(l.dueAt);
        return (
          <AttentionBanner
            key={l.id}
            level="warning"
            title={left === 0 ? `${l.bookTitle} is due today` : `${l.bookTitle} is due soon`}
            actionLabel={showAction ? "View loan" : undefined}
            actionTo={showAction ? loansRoute : undefined}
          >
            Due on {formatDate(l.dueAt)}. Return it at the desk or request a renewal if eligible.
          </AttentionBanner>
        );
      })}
    </div>
  );
}
