import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as librarianService from "@/services/librarianService";
import RequestQueueTable from "../components/RequestQueueTable";
import StudentCodeLookup, { type FoundStudent } from "../components/StudentCodeLookup";

export function BooksToReleasePanel({ toolbarHeader }: { toolbarHeader?: ReactNode } = {}) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<FoundStudent | null>(null);
  const query = found?.studentNumber ?? search;
  const list = useAsync(() => librarianService.listBooksToRelease({ search: query || undefined }), [query]);
  // The server search is a substring match, so keep only this student's own pickups.
  const rows = (list.data ?? []).filter((r) => !found || r.student.studentNumber.toLocaleLowerCase() === found.studentNumber.toLocaleLowerCase());

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <StudentCodeLookup student={found} onFound={setFound} onClear={() => setFound(null)} />
        <div className="staff-search-field">
          <Search size={16} aria-hidden="true" />
          <SearchInput value={search} onChange={setSearch} placeholder="Search student, number, book or barcode…" />
        </div>
      </div>
      {list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card staff-white-table-card staff-requests-table-card">
          {found && rows.length === 0
            ? <p className="card-pad subtle">No books waiting for {found.firstName} {found.lastName}.</p>
            : <RequestQueueTable rows={rows} onOpen={(r) => navigate(ROUTES.staff.handover(r.requestId))} />}
        </div>
      )}
    </div>
  );
}

export default function BooksToReleasePage() {
  return (
    <div className="page">
      <PageHero title="Books to Release" description="Approved borrowing requests and reservation offers are released here. Verify the student and copy; a loan starts only when you confirm handover." compact />
      <BooksToReleasePanel />
    </div>
  );
}