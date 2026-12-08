import { Link } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { matchesSearch, useSearchTerm } from "@/hooks/useSearchTerm";
import * as renewalsService from "@/services/renewalsService";
import type { RenewalView } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";

const COLUMNS: Column<RenewalView>[] = [
  { key: "bookTitle", header: "Book" },
  { key: "requestedAt", header: "Requested", render: (r) => formatDate(r.requestedAt) },
  { key: "requestedDurationDays", header: "Duration", render: (r) => `${r.requestedDurationDays} days` },
  { key: "status", header: "Result", render: (r) => <StatusBadge status={r.status} /> },
  { key: "oldDueAt", header: "Old due date", render: (r) => (r.oldDueAt ? formatDate(r.oldDueAt) : "—") },
  { key: "newDueAt", header: "New due date", render: (r) => (r.newDueAt ? formatDate(r.newDueAt) : "—") },
  { key: "decisionReason", header: "Reason", render: (r) => r.decisionReason ?? "—" },
];

export function RenewalRequestsPanel() {
  const list = useAsync(() => renewalsService.listMyRenewals(), []);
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
    <div className="card">
      <DataTable columns={COLUMNS} rows={rows} rowKey={(r) => r.id} empty="No renewals yet." />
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