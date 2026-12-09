import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Info, Receipt, Search } from "lucide-react";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Money from "@/components/data-display/Money";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import StatusBadge from "@/components/data-display/StatusBadge";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import Alert from "@/components/feedback/Alert";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useDebounce } from "@/hooks/useDebounce";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import * as finesService from "@/services/finesService";
import type { StaffFine } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";
import { can } from "@/utils/permissions";

const PAGE_SIZE = 15;
type Dialog = { kind: "waive"; fine: StaffFine } | null;
type FineFilter = "" | "UNPAID" | "PAID" | "WAIVED";

const EMPTY_BY_STATUS: Record<FineFilter, { title: string; text: string }> = {
  "": { title: "No fines yet", text: "Fines assessed for damaged or lost copies will appear here." },
  UNPAID: { title: "No unpaid fines", text: "All assessed fines have been settled or waived." },
  PAID: { title: "No paid fines", text: "Settled fines will appear here once payment is recorded." },
  WAIVED: { title: "No waived fines", text: "Waived fine balances will appear here." },
};

function friendlyLoadError(raw: string): string {
  if (/internal server error|500|unexpected/i.test(raw)) {
    return "We ran into a problem loading fines. Please try again in a moment.";
  }
  return raw;
}

export function FinesManagementPanel({ toolbarHeader }: { toolbarHeader?: ReactNode } = {}) {
  const { user } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search);
  const [status, setStatus] = useState<FineFilter>("");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialog>(null);
  const list = useAsync(
    () => finesService.listFinesPage({ status: status || undefined, search: debouncedSearch || undefined, page, pageSize: PAGE_SIZE }),
    [status, debouncedSearch, page],
  );
  const canManage = user ? can(user, "FINE_MANAGE") : false;
  const canWaive = user ? can(user, "FINE_WAIVE") : false;
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;
  const searching = Boolean(debouncedSearch.trim());
  const emptyCopy = EMPTY_BY_STATUS[status];

  const columns: Column<StaffFine>[] = [
    { key: "student", header: "Student", mobilePrimary: true, render: (fine) => `${fine.student.firstName} ${fine.student.lastName} (${fine.student.studentNumber})` },
    { key: "bookTitle", header: "Book" },
    { key: "fineType", header: "Fine type", render: (fine) => fine.fineTypeLabel ?? statusLabel(fine.fineType) },
    { key: "amount", header: "Amount", headerClassName: "table-num-cell", className: "table-num-cell", render: (fine) => <Money value={fine.amount} /> },
    {
      key: "status",
      header: "Status",
      render: (fine) => fine.status === "UNPAID"
        ? <span className="badge badge-warn">Unpaid</span>
        : <StatusBadge status={fine.status} />,
    },
    { key: "recordedAt", header: "Date", render: (fine) => formatDate(fine.recordedAt) },
    {
      key: "actions",
      header: "Actions",
      render: (fine) => fine.status === "UNPAID"
        ? (
          <div className="table-actions">
            {canManage && <Link className="btn btn-secondary btn-sm" style={{ textDecoration: "none" }} to={`${ROUTES.staff.fines}?tab=payments&fineId=${encodeURIComponent(fine.id)}`}>Record payment</Link>}
            {canWaive && <Button variant="danger-outline" size="sm" onClick={() => setDialog({ kind: "waive", fine })}>Waive</Button>}
          </div>
        )
        : null,
    },
  ];

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <div className="staff-search-field">
          <Search size={16} aria-hidden="true" />
          <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Search student, number, book or receipt…" />
        </div>
        <Tabs<FineFilter>
          variant="pills"
          active={status}
          onChange={(value) => { setStatus(value); setPage(1); }}
          tabs={[
            { key: "", label: "All", count: status === "" ? meta?.total : undefined },
            { key: "UNPAID", label: "Unpaid", count: status === "UNPAID" ? meta?.total : undefined },
            { key: "PAID", label: "Paid", count: status === "PAID" ? meta?.total : undefined },
            { key: "WAIVED", label: "Waived", count: status === "WAIVED" ? meta?.total : undefined },
          ]}
          ariaLabel="Fine status filter tabs"
          idPrefix="fines-filter"
        />
      </div>

      <p className="staff-info-note">
        <Info size={15} aria-hidden="true" />
        <span>Fines are created automatically when a book is returned damaged or marked lost.</span>
      </p>

      {!canManage && <Alert kind="info">Read-only access. Fine actions require the FINE_MANAGE capability.</Alert>}

      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState
          title="Couldn't load fines"
          message={friendlyLoadError(list.error)}
          onRetry={() => void list.reload()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Receipt />}
          title={searching ? "No fines match your search" : emptyCopy.title}
          text={searching ? "Try a different student, book, or receipt number." : emptyCopy.text}
        />
      ) : (
        <div className="card staff-white-table-card">
          <DataTable columns={columns} rows={rows} rowKey={(fine) => fine.id} empty={emptyCopy.title} pageSize={PAGE_SIZE} />
          {meta && <Pagination
            page={meta.page}
            totalPages={totalPages}
            from={meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1}
            to={Math.min(meta.total, meta.page * meta.pageSize)}
            total={meta.total}
            onPrev={() => setPage((current) => Math.max(1, current - 1))}
            onNext={() => setPage((current) => Math.min(totalPages, current + 1))}
            onPageChange={setPage}
          />}
        </div>
      )}
      {dialog?.kind === "waive" && <ConfirmDialog
        title={`Waive ${dialog.fine.fineTypeLabel ?? statusLabel(dialog.fine.fineType)} for ${dialog.fine.student.firstName} ${dialog.fine.student.lastName}?`}
        message={`The balance of ₱${dialog.fine.balance.toFixed(2)} will be waived.`}
        details={[
          { label: "Student", value: `${dialog.fine.student.firstName} ${dialog.fine.student.lastName}` },
          { label: "Fine", value: dialog.fine.fineTypeLabel ?? statusLabel(dialog.fine.fineType) },
          { label: "Amount", value: <Money value={dialog.fine.amount} /> },
        ]}
        variant="destructive"
        confirmLabel="Waive fine"
        reasonLabel="Reason (required and audited)"
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => {
          await finesService.waiveFine(dialog.fine.id, { reason });
          toast.success("Fine waived.");
          await list.reload();
        }}
      />}
    </div>
  );
}

export default function FinesManagementPage() {
  return (
    <div className="page">
      <PageHero
        title="Fines"
        description="Review assessed fines and waive eligible unpaid balances."
        compact
      />
      <FinesManagementPanel />
    </div>
  );
}
