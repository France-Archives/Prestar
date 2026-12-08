import { Link } from "react-router-dom";
import { History } from "lucide-react";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { matchesSearch, useSearchTerm } from "@/hooks/useSearchTerm";
import * as borrowingService from "@/services/borrowingService";
import type { Loan } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";

const COLUMNS: Column<Loan>[] = [
  { key: "bookTitle", header: "Book" },
  { key: "copyBarcode", header: "Copy" },
  { key: "borrowedAt", header: "Borrowed", render: (l) => formatDate(l.borrowedAt) },
  { key: "dueAt", header: "Due", render: (l) => formatDate(l.dueAt) },
  { key: "returnedAt", header: "Returned", render: (l) => (l.returnedAt ? formatDate(l.returnedAt) : "—") },
  { key: "renewedCount", header: "Renewals" },
  { key: "status", header: "Status", render: (l) => <StatusBadge status={l.status} /> },
];

export function BorrowingHistoryPanel() {
  const list = useAsync(() => borrowingService.getMyHistory(), []);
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
        action={<Link to={ROUTES.student.books} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Browse books</Link>}
      />
    );
  }

  return (
    <div className="card">
      <DataTable columns={COLUMNS} rows={rows} rowKey={(l) => l.id} empty="No past loans yet." />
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