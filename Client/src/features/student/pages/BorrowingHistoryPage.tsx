import { Link } from "react-router-dom";
import { AlertTriangle, Check, History } from "lucide-react";
import StatusBadge from "@/components/data-display/StatusBadge";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import BookCover from "@/features/books/components/BookCover";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { matchesSearch, useSearchTerm } from "@/hooks/useSearchTerm";
import * as borrowingService from "@/services/borrowingService";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";
import { BookStepTracker, type TrackerStep } from "../components/BookTracker";
import { useStudentBookCovers } from "../components/useStudentBookCovers";

export function BorrowingHistoryPanel() {
  const list = useAsync(() => borrowingService.getMyHistory(), []);
  const { lookup } = useStudentBookCovers();
  const [q] = useSearchTerm(); // from the navbar search box (?q=)

  // Search runs on the loaded history (book, copy barcode, status).
  const rows = (list.data ?? []).filter((l) => matchesSearch(q, l.bookTitle, l.copyBarcode, statusLabel(l.status)));

  if (list.loading) return <LoadingState rows={3} />;
  if (list.error) return <ErrorState message={list.error} onRetry={() => void list.reload()} />;

  if (rows.length === 0) {
    const searching = Boolean(q.trim());
    return (
      <EmptyState
        icon={<History />}
        title={searching ? "No past loans match your search" : "No past loans yet"}
        text={searching ? "Clear the search box to see all your past loans." : "Returned and completed loans will appear here."}
        action={<Link to={ROUTES.student.books} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Find books</Link>}
      />
    );
  }

  return (
    <div className={`req-cards-grid${rows.length === 1 ? " is-single" : ""}`}>
      {rows.map((l) => {
        const resolved = lookup(l.bookId, l.bookTitle);
        const coverUrl = l.coverImageUrl ?? resolved.coverImageUrl ?? null;
        const author = resolved.author ?? undefined;
        const isReturned = l.status === "RETURNED";

        const steps: TrackerStep[] = [
          {
            key: "borrowed",
            label: "Borrowed",
            sublabel: formatDate(l.borrowedAt),
            icon: Check,
            state: "done",
          },
          {
            key: "due",
            label: "Due",
            sublabel: formatDate(l.dueAt),
            icon: Check,
            state: "done",
          },
          {
            key: "final",
            label: isReturned ? "Returned" : statusLabel(l.status),
            sublabel: l.returnedAt ? formatDate(l.returnedAt) : null,
            icon: isReturned ? Check : AlertTriangle,
            state: isReturned ? "done" : "error",
          },
        ];

        return (
          <article key={l.id} className="card req-card">
            <div className="req-card__top">
              <BookCover src={coverUrl} title={l.bookTitle} author={author} className="req-card__cover" />
              <div className="req-card__main">
                <div className="req-card__head">
                  <div className="req-card__title-group">
                    <h3 className="req-card__title">{l.bookTitle}</h3>
                    {author && <span className="subtle req-card__author">{author}</span>}
                  </div>
                  <StatusBadge status={l.status} />
                </div>
                <p className="subtle req-card__meta">
                  Copy {l.copyBarcode} · Borrowed {formatDate(l.borrowedAt)}
                  {l.renewedCount > 0 ? ` · Renewed ${l.renewedCount}×` : ""}
                </p>
              </div>
            </div>

            <BookStepTracker steps={steps} ariaLabel="Loan history progress" />
          </article>
        );
      })}
    </div>
  );
}

export default function BorrowingHistoryPage() {
  return (
    <div className="page">
      <PageHero title="Borrowing history" description="Returned and lost loans. History stays available even when your COR has expired or your account is suspended." compact />
      <BorrowingHistoryPanel />
    </div>
  );
}
