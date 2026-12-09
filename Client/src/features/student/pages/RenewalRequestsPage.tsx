import { Link } from "react-router-dom";
import { Check, Clock, RefreshCw, X } from "lucide-react";
import StatusBadge from "@/components/data-display/StatusBadge";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import BookCover from "@/features/books/components/BookCover";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { matchesSearch, useSearchTerm } from "@/hooks/useSearchTerm";
import * as renewalsService from "@/services/renewalsService";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";
import { BookStepTracker, type TrackerStep } from "../components/BookTracker";
import { useStudentBookCovers } from "../components/useStudentBookCovers";

export function RenewalRequestsPanel() {
  const list = useAsync(() => renewalsService.listMyRenewals(), []);
  const { lookup } = useStudentBookCovers();
  const [q] = useSearchTerm(); // from the navbar search box (?q=)

  // Search runs on the loaded renewal records (book, result, reason).
  const rows = (list.data ?? []).filter((r) => matchesSearch(q, r.bookTitle, statusLabel(r.status), r.decisionReason));

  if (list.loading) return <LoadingState rows={3} />;
  if (list.error) return <ErrorState message={list.error} onRetry={() => void list.reload()} />;

  if (rows.length === 0) {
    const searching = Boolean(q.trim());
    return (
      <EmptyState
        icon={<RefreshCw />}
        title={searching ? "No renewals match your search" : "No renewals yet"}
        text={searching ? "Clear the search box to see all your renewals." : "Use the Renew button on an active loan to request more time."}
        action={<Link to={`${ROUTES.student.borrowings}?tab=loans`} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>View active loans</Link>}
      />
    );
  }

  return (
    <div className={`req-cards-grid${rows.length === 1 ? " is-single" : ""}`}>
      {rows.map((r) => {
        const resolved = lookup(null, r.bookTitle);
        const approved = r.status === "APPROVED";
        const rejected = r.status === "REJECTED";
        // Only the real steps present in RenewalView: Requested -> Result (Approved / Declined / Pending).
        const steps: TrackerStep[] = [
          {
            key: "requested",
            label: "Requested",
            sublabel: formatDate(r.requestedAt),
            icon: Check,
            state: "done",
          },
          {
            key: "result",
            label: approved ? "Approved" : rejected ? "Declined" : "Pending",
            sublabel: approved && r.newDueAt ? `Due ${formatDate(r.newDueAt)}` : null,
            icon: approved ? Check : rejected ? X : Clock,
            state: approved ? "done" : rejected ? "error" : "current",
          },
        ];

        return (
          <article key={r.id} className="card req-card">
            <div className="req-card__top">
              <BookCover
                src={resolved.coverImageUrl}
                title={r.bookTitle}
                author={resolved.author ?? undefined}
                className="req-card__cover"
              />
              <div className="req-card__main">
                <div className="req-card__head">
                  <div className="req-card__title-group">
                    <h3 className="req-card__title">{r.bookTitle}</h3>
                    {resolved.author && <span className="subtle req-card__author">{resolved.author}</span>}
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                <p className="subtle req-card__meta">
                  +{r.requestedDurationDays} days
                  {r.oldDueAt ? ` · Previous due ${formatDate(r.oldDueAt)}` : ""}
                  {r.newDueAt ? ` · New due ${formatDate(r.newDueAt)}` : ""}
                </p>
                {r.decisionReason && <p className="subtle req-card__note">{r.decisionReason}</p>}
              </div>
            </div>

            <BookStepTracker steps={steps} ariaLabel="Renewal progress" />
          </article>
        );
      })}
    </div>
  );
}

// Renewals are decided automatically. To renew, use "Renew" on an active loan.
export default function RenewalRequestsPage() {
  return (
    <div className="page">
      <PageHero title="Renewal history" description="Renewals are approved automatically when you are eligible and nobody is waiting for the title. The new due date counts from the approval date." compact actions={<Link to={`${ROUTES.student.borrowings}?tab=loans`} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Renew a loan</Link>} />
      <RenewalRequestsPanel />
    </div>
  );
}
