import { useState, type ReactNode } from "react";
import { Info, RefreshCw, Search } from "lucide-react";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import SearchInput from "@/components/forms/SearchInput";
import StatusBadge from "@/components/data-display/StatusBadge";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import * as renewalsService from "@/services/renewalsService";
import type { StaffRenewalView } from "@/types";
import { formatDate } from "@/utils/formatDate";

const COLUMNS: Column<StaffRenewalView>[] = [
  { key: "student", header: "Student", mobilePrimary: true, render: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.studentNumber})` },
  { key: "bookTitle", header: "Book" },
  { key: "requestedAt", header: "Requested", render: (r) => formatDate(r.requestedAt) },
  { key: "requestedDurationDays", header: "Duration", render: (r) => `${r.requestedDurationDays} days` },
  { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
  { key: "oldDueAt", header: "Old due", render: (r) => (r.oldDueAt ? formatDate(r.oldDueAt) : "—") },
  { key: "newDueAt", header: "New due", render: (r) => (r.newDueAt ? formatDate(r.newDueAt) : "—") },
  { key: "decisionReason", header: "Reason", render: (r) => r.decisionReason ?? "—" },
];

// Staff observe renewals. The Server decides them automatically.
export function RenewalManagementPanel({ toolbarHeader }: { toolbarHeader?: ReactNode } = {}) {
  const [search, setSearch] = useState("");
  const list = useAsync(() => renewalsService.listStaffRenewals({ search: search || undefined }), [search]);
  const rows = list.data ?? [];
  const searching = Boolean(search.trim());

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <div className="staff-search-field">
          <Search size={16} aria-hidden="true" />
          <SearchInput value={search} onChange={setSearch} placeholder="Search student or book…" />
        </div>
      </div>

      <p className="staff-info-note">
        <Info size={15} aria-hidden="true" />
        <span>Renewals are approved automatically. A student is refused when someone is waiting for the book.</span>
      </p>

      {list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<RefreshCw />}
          title={searching ? "No renewal requests match your search" : "No renewal requests"}
          text={searching ? "Try a different student name or book title." : "Renewal decisions will appear here as students request more time."}
        />
      ) : (
        <div className="card staff-white-table-card">
          <DataTable columns={COLUMNS} rows={rows} rowKey={(r) => r.id} empty="No renewal requests." />
        </div>
      )}
    </div>
  );
}

export default function RenewalManagementPage() {
  return (
    <div className="page">
      <PageHero title="Renewals" description="History of renewal decisions. The new due date counts from the approval date." compact />
      <RenewalManagementPanel />
    </div>
  );
}