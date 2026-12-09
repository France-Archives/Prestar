import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { matchesSearch, useSearchTerm } from "@/hooks/useSearchTerm";
import * as borrowingService from "@/services/borrowingService";
import { daysUntil } from "@/utils/formatDate";
import DueDateAlert from "../components/DueDateAlert";
import MyActiveLoans from "../components/MyActiveLoans";

export function MyBorrowingsPanel() {
  const loans = useAsync(() => borrowingService.listMyLoans({ status: "ACTIVE" }), []);
  const [q] = useSearchTerm(); // from the navbar search box (?q=)

  const all = loans.data ?? [];
  // The search only narrows the list below. Due/overdue alerts always use ALL active loans.
  const shown = all.filter((l) => matchesSearch(q, l.bookTitle, l.copyBarcode));
  const noMatch = Boolean(q.trim()) && all.length > 0 && shown.length === 0;
  const hasOverdue = all.some((l) => l.status === "OVERDUE" || daysUntil(l.dueAt) < 0);

  if (loans.loading) return <LoadingState rows={3} />;
  if (loans.error) return <ErrorState message={loans.error} onRetry={() => void loans.reload()} />;

  return (
    <div className="stack">
      <DueDateAlert loans={all} />
      {hasOverdue && (
        <p className="subtle">Fines are paid in person at the library. You will see fine notices in your notifications.</p>
      )}
      {noMatch ? (
        <EmptyState
          icon={<BookOpen />}
          title="No loans match your search"
          text="Clear the search box to see all your loans."
          action={<Link to={ROUTES.student.books} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Browse books</Link>}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<BookOpen />}
          title="No active loans"
          text="Borrow a book from the catalog to see your active loans here."
          action={<Link to={ROUTES.student.books} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Browse books</Link>}
        />
      ) : (
        <MyActiveLoans loans={shown} onChanged={() => void loans.reload()} />
      )}
    </div>
  );
}

export default function MyBorrowingsPage() {
  return (
    <div className="page">
      <PageHero title="My loans" description="Returns are confirmed by library staff at the desk. Bring the book to the library." compact actions={<Link to={`${ROUTES.student.borrowings}?tab=history`} className="link-btn">Borrowing history</Link>} />
      <MyBorrowingsPanel />
    </div>
  );
}