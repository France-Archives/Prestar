import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import CustomSelect from "@/components/forms/CustomSelect";
import SearchInput from "@/components/forms/SearchInput";
import StatusBadge from "@/components/data-display/StatusBadge";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { BorrowingRequestStatus, StaffBorrowingRequest } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";
import { DeadlineCell } from "@/features/student/components/BookTracker";
import HandoverModal from "../components/HandoverModal";

const PAGE_SIZE = 15;
const STATUSES: BorrowingRequestStatus[] = ["PENDING", "APPROVED", "RELEASE_REJECTED", "CLAIMED", "EXPIRED", "CANCELLED"];
type Action = { kind: "approve" | "reject" | "cancel"; row: StaffBorrowingRequest };

// Reject Handover lives on the handover page. Cancel Request withdraws an open request (Pending or Approved, not picked up).
export function BorrowingRequestsPanel({
  toolbarHeader,
  initialHandoverId,
  onHandoverClose,
}: {
  toolbarHeader?: ReactNode;
  initialHandoverId?: string | null;
  onHandoverClose?: () => void;
} = {}) {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | BorrowingRequestStatus>("");
  const [action, setAction] = useState<Action | null>(null);
  const [handoverRequestId, setHandoverRequestId] = useState<string | null>(initialHandoverId ?? null);

  useEffect(() => {
    if (initialHandoverId) setHandoverRequestId(initialHandoverId);
  }, [initialHandoverId]);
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
    {
      key: "student",
      header: "Student",
      mobilePrimary: true,
      render: (r) => (
        <div className="return-student-cell">
          <strong>{r.student.firstName} {r.student.lastName}</strong>
          <span className="subtle">{r.student.studentNumber}</span>
        </div>
      ),
    },
    {
      key: "bookTitle",
      header: "Book",
      render: (r) => {
        const qty = r.quantity ?? 1;
        return (
          <span className="request-book-cell">
            <span>{r.bookTitle}</span>
            {qty > 1 && <span className="qty-badge" title={`${qty} copies`}>×{qty}</span>}
          </span>
        );
      },
    },
    { key: "copy", header: "Copy", render: (r) => r.copy?.barcode ?? null },
    { key: "requestedDurationDays", header: "Loan", render: (r) => `${r.requestedDurationDays} days` },
    { key: "requestedAt", header: "Requested", render: (r) => formatDate(r.requestedAt) },
    {
      key: "pickupDeadline",
      header: "Pickup by",
      render: (r) => (
        <DeadlineCell
          startDate={r.approvedAt ?? r.requestedAt}
          deadlineDate={r.pickupDeadline}
          open={r.status === "APPROVED"}
        />
      ),
    },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "actions",
      header: "Actions",
      render: (r) => {
        const open = r.status === "APPROVED";
        if (r.status !== "PENDING" && !open) return null;
        return (
          <div className="table-actions">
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
              <Link to="/staff/requests?tab=release" className="btn btn-ghost btn-sm">
                Go to Ready for pickup
              </Link>
            )}
            {(open || r.status === "PENDING") && (
              <Button variant="danger-outline" size="sm" onClick={() => setAction({ kind: "cancel", row: r })}>
                Cancel request
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <div className="requests-filter-row">
          <div className="staff-search-field">
            <Search size={16} aria-hidden="true" />
            <SearchInput value={search} onChange={setSearch} placeholder="Search student, book or barcode…" />
          </div>
          <CustomSelect className="requests-status-select" ariaLabel="Status" value={status} onChange={(next) => setStatus(next as "" | BorrowingRequestStatus)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </CustomSelect>
        </div>
      </div>
      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card staff-white-table-card staff-requests-table-card">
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
          title="Cancel this request?"
          message="The copy returns to the shelf and the student is notified."
          details={[
            { label: "Book", value: action.row.bookTitle },
            { label: "Student", value: `${action.row.student.firstName} ${action.row.student.lastName}` },
            { label: "Copy", value: action.row.copy?.barcode ?? "—" },
          ]}
          variant="destructive"
          confirmLabel="Cancel request"
          cancelLabel="Keep request"
          reasonLabel="Reason for cancelling"
          onClose={() => setAction(null)}
          onConfirm={async (reason) => {
            await librarianService.cancelBorrowingRequestAsStaff(action.row.id, reason);
            toast.success("Request cancelled.");
            await list.reload();
          }}
        />
      )}
      {handoverRequestId && (
        <HandoverModal
          requestId={handoverRequestId}
          onClose={() => {
            setHandoverRequestId(null);
            onHandoverClose?.();
          }}
          onCompleted={() => list.reload()}
        />
      )}
    </div>
  );
}

export default function BorrowingRequestsPage() {
  return (
    <div className="page">
      <PageHero title="Borrowing requests" description="Review and cancel student borrowing requests. Hand over books in Ready for pickup." compact />
      <BorrowingRequestsPanel />
      {handoverRequestId && (
        <HandoverModal
          requestId={handoverRequestId}
          onClose={() => {
            setHandoverRequestId(null);
            onHandoverClose?.();
          }}
          onCompleted={() => list.reload()}
        />
      )}
    </div>
  );
}