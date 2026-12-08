import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import StatusBadge from "@/components/data-display/StatusBadge";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { BorrowingRequestStatus, StaffBorrowingRequest } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";

const PAGE_SIZE = 15;
const STATUSES: BorrowingRequestStatus[] = ["PENDING", "APPROVED", "RELEASE_REJECTED", "CLAIMED", "EXPIRED", "CANCELLED"];
type Action = { kind: "approve" | "reject" | "cancel"; row: StaffBorrowingRequest };

// Reject Handover lives on the handover page. Cancel Request withdraws an open request (Pending or Approved, not picked up).
export function BorrowingRequestsPanel() {
  const navigate = useNavigate();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | BorrowingRequestStatus>("");
  const [action, setAction] = useState<Action | null>(null);
  // The page belongs to the filters it was chosen under, so changing a filter is back to page 1 with no extra request.
  const filterKey = `${status}|${search}`;
  const [paged, setPaged] = useState({ key: filterKey, page: 1 });
  const page = paged.key === filterKey ? paged.page : 1;
  const setPage = (next: number) => setPaged({ key: filterKey, page: next });
  const list = useAsync(
    () => librarianService.listStaffBorrowingRequests({ status: status || undefined, search: search || undefined, page, pageSize: PAGE_SIZE }),
    [status, search, page],
  );
  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;
  // Acting on the last row of the last page leaves that page empty, so step back instead of showing nothing.
  useEffect(() => {
    if (!list.loading && list.data && list.data.data.length === 0 && page > totalPages) setPage(totalPages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.loading, list.data, page, totalPages]);

  const columns: Column<StaffBorrowingRequest>[] = [
    { key: "student", header: "Student", render: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.studentNumber})` },
    { key: "bookTitle", header: "Book" },
    { key: "copy", header: "Copy", render: (r) => r.copy?.barcode ?? "—" },
    { key: "requestedDurationDays", header: "Loan", render: (r) => `${r.requestedDurationDays} days` },
    { key: "requestedAt", header: "Requested", render: (r) => formatDate(r.requestedAt) },
    { key: "pickupDeadline", header: "Pickup by", render: (r) => (r.pickupDeadline ? formatDate(r.pickupDeadline) : "—") },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "actions",
      header: "",
      render: (r) => {
        const open = r.status === "APPROVED";
        return (
          <div className="row-actions">
            {r.status === "PENDING" && (
              <>
                <Button size="sm" onClick={() => setAction({ kind: "approve", row: r })}>
                  Approve
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setAction({ kind: "reject", row: r })}>
                  Reject
                </Button>
              </>
            )}
            {open && (
              <Button size="sm" onClick={() => navigate(ROUTES.staff.handover(r.id))}>
                Handover
              </Button>
            )}
            {(open || r.status === "PENDING") && (
              <Button variant="ghost" size="sm" onClick={() => setAction({ kind: "cancel", row: r })}>
                Cancel request
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="panel-content">
      <div className="toolbar" style={{ marginTop: 0 }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search student, book or barcode…" />
        <select className="select" style={{ width: "auto" }} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as "" | BorrowingRequestStatus)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </select>
      </div>
      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card">
          <DataTable columns={columns} rows={list.data?.data ?? []} rowKey={(r) => r.id} empty="No requests match." pageSize={PAGE_SIZE} />
          {meta && <Pagination
            page={page}
            totalPages={totalPages}
            from={meta.total === 0 ? 0 : (page - 1) * meta.pageSize + 1}
            to={Math.min(meta.total, page * meta.pageSize)}
            total={meta.total}
            onPrev={() => setPage(Math.max(1, page - 1))}
            onNext={() => setPage(Math.min(totalPages, page + 1))}
            onPageChange={setPage}
          />}
        </div>
      )}
      {(action?.kind === "approve" || action?.kind === "reject") && (
        <ConfirmDialog
          title={`${action.kind === "approve" ? "Approve" : "Reject"} request for ${action.row.student.firstName} ${action.row.student.lastName}?`}
          message={action.kind === "approve"
            ? `${action.row.bookTitle} will be approved for pickup by ${action.row.student.firstName} ${action.row.student.lastName}.`
            : `${action.row.bookTitle} will be rejected and ${action.row.student.firstName} ${action.row.student.lastName} will be notified.`}
          details={[{ label: "Book", value: action.row.bookTitle }, { label: "Student", value: `${action.row.student.firstName} ${action.row.student.lastName}` }]}
          variant={action.kind === "reject" ? "destructive" : "positive"}
          confirmLabel={action.kind === "approve" ? "Approve request" : "Reject request"}
          reasonLabel={action.kind === "reject" ? "Reason for rejection" : undefined}
          onClose={() => setAction(null)}
          onConfirm={async (reason) => {
            await librarianService.reviewBorrowingRequest(
              action.row.id,
              action.kind === "approve" ? "approve" : "reject",
              reason,
            );
            toast.success(action.kind === "approve" ? "Request approved." : "Request rejected.");
            await list.reload();
          }}
        >
        </ConfirmDialog>
      )}
      {action?.kind === "cancel" && (
        <ConfirmDialog
          title={`Cancel request for ${action.row.student.firstName} ${action.row.student.lastName}?`}
          message={`${action.row.bookTitle} will be cancelled${action.row.copy ? `, copy ${action.row.copy.barcode} goes back on the shelf` : ""} and the student will be notified.`}
          details={[{ label: "Book", value: action.row.bookTitle }, { label: "Student", value: `${action.row.student.firstName} ${action.row.student.lastName}` }]}
          variant="destructive"
          confirmLabel="Cancel request"
          reasonLabel="Reason for cancelling"
          onClose={() => setAction(null)}
          onConfirm={async (reason) => {
            await librarianService.cancelBorrowingRequestAsStaff(action.row.id, reason);
            toast.success("Request cancelled.");
            await list.reload();
          }}
        />
      )}
    </div>
  );
}

export default function BorrowingRequestsPage() {
  return (
    <div className="page">
      <PageHero title="Borrowing requests" description="Eligible requests are approved automatically when a copy is available. Staff handle the pickup, not the approval." compact />
      <BorrowingRequestsPanel />
    </div>
  );
}