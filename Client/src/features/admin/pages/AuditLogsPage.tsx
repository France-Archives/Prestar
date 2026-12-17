import { useState } from "react";
import { Info, Search } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import CustomSelect from "@/components/forms/CustomSelect";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import { useDebounce } from "@/hooks/useDebounce";
import * as adminService from "@/services/adminService";
import type { UserRole } from "@/types";
import { statusLabel } from "@/utils/constants";
import AuditLogTable from "../components/AuditLogTable";
import { readableAuditAction } from "../utils/auditLogDisplay";

const PAGE_SIZE = 15;
const ROLES: UserRole[] = ["ADMIN", "LIBRARIAN", "STUDENT"];
const ACTIONS = [
  "FINE_WAIVED", "FINE_SETTLED", "FINE_ASSESSED", "FINE_UPDATED", "PAYMENT_RECORDED", "PAYMENT_VOIDED",
  "REQUEST_APPROVED", "REQUEST_REJECTED", "REQUEST_CANCELLED", "REQUEST_CREATED", "REQUEST_UPDATED",
  "LOAN_RETURNED", "LOAN_MARKED_LOST", "HANDOVER_CLAIMED", "LOAN_UPDATED", "LOAN_RENEWED",
  "COR_APPROVED", "COR_REJECTED", "COR_SUBMITTED", "COR_UPDATED",
  "BOOK_CREATED", "BOOK_UPDATED", "BOOK_DELETED", "BOOK_COPY_ADDED", "BOOK_COPY_UPDATED", "BOOK_COPY_DELETED",
  "CATEGORY_CREATED", "AUTHOR_CREATED",
  "LIBRARIAN_CREATED", "LIBRARIAN_APPLICATION_SUBMITTED", "LIBRARIAN_APPLICATION_APPROVED", "LIBRARIAN_APPLICATION_REJECTED", "ADMIN_CREATED", "USER_STATUS_CHANGED", "USER_UPDATED", "USER_REGISTERED",
  "TERM_CREATED", "TERM_UPDATED", "RESERVATION_PLACED", "RESERVATION_UPDATED",
] as const;

export default function AuditLogsPage() {
  const [search, setSearch] = useState("");
  const deferredSearch = useDebounce(search);
  const [role, setRole] = useState<"" | UserRole>("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  const list = useAsync(
    () => adminService.listAuditLogs({
      search: deferredSearch || undefined,
      actorRole: role || undefined,
      action: action || undefined,
      from: from || undefined,
      to: to || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [deferredSearch, role, action, from, to, page],
  );

  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;
  const reset = () => setPage(1);
  // Judged from the inputs, not only meta, so the note goes as soon as a date is picked.
  const searchWindow = deferredSearch.trim() && !from && !to ? meta?.searchFrom : undefined;

  return (
    <div className="page staff-hub-page">
      <PageHero
        title="Audit logs"
        description="Who did what and when: handovers, returns, fines, COR reviews, account and setting changes."
        compact
      />

      <div className="staff-hub-stack">
        <div className="card staff-hub-toolbar-card">
          <div className="audit-filters-row">
            <div className="staff-search-field audit-filters__search">
              <Search size={16} aria-hidden="true" />
              <SearchInput
                value={search}
                onChange={(v) => { setSearch(v); reset(); }}
                placeholder="Search summary, actor or action…"
              />
            </div>
            <CustomSelect
              className="audit-filters__select"
              ariaLabel="Actor role"
              value={role}
              onChange={(next) => { setRole(next as "" | UserRole); reset(); }}
            >
              <option value="">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>{statusLabel(r)}</option>
              ))}
            </CustomSelect>
            <CustomSelect
              className="audit-filters__select"
              ariaLabel="Action"
              value={action}
              onChange={(next) => { setAction(next); reset(); }}
            >
              <option value="">All actions</option>
              {ACTIONS.map((value) => (
                <option key={value} value={value}>{readableAuditAction(value)}</option>
              ))}
            </CustomSelect>
            <label className="audit-filters__date">
              <span>From</span>
              <input
                type="date"
                className="input"
                aria-label="From"
                value={from}
                onChange={(e) => { setFrom(e.target.value); reset(); }}
              />
            </label>
            <label className="audit-filters__date">
              <span>To</span>
              <input
                type="date"
                className="input"
                aria-label="To"
                value={to}
                onChange={(e) => { setTo(e.target.value); reset(); }}
              />
            </label>
          </div>
        </div>

        <p className="staff-info-note">
          <Info size={15} aria-hidden="true" />
          <span>Entries are read from the backend audit log and cannot be edited or deleted.</span>
        </p>

        {searchWindow && (
          <Alert kind="info">
            Searching the last 12 months (since {searchWindow}). Pick dates to search older entries.
          </Alert>
        )}

        {list.loading && !list.data ? (
          <LoadingState rows={5} />
        ) : list.error ? (
          <ErrorState message={list.error} onRetry={() => void list.reload()} />
        ) : (
          <div className="card staff-white-table-card audit-table-card">
            <AuditLogTable rows={list.data?.data ?? []} />
            {meta && (
              <Pagination
                page={meta.page}
                totalPages={totalPages}
                from={meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1}
                to={Math.min(meta.total, meta.page * meta.pageSize)}
                total={meta.total}
                onPrev={() => setPage(Math.max(1, page - 1))}
                onNext={() => setPage(Math.min(totalPages, page + 1))}
                onPageChange={setPage}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
