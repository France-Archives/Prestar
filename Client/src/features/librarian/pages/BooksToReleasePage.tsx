import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import * as librarianService from "@/services/librarianService";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import BatchHandoverModal from "../components/BatchHandoverModal";
import HandoverModal from "../components/HandoverModal";
import RequestQueueTable from "../components/RequestQueueTable";
import StudentCodeLookup, { type FoundStudent } from "../components/StudentCodeLookup";

export function BooksToReleasePanel({
  toolbarHeader,
  initialHandoverId,
  onHandoverClose,
}: {
  toolbarHeader?: ReactNode;
  initialHandoverId?: string | null;
  onHandoverClose?: () => void;
} = {}) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<FoundStudent | null>(null);
  const [handoverRequestId, setHandoverRequestId] = useState<string | null>(initialHandoverId ?? null);

  const [ticks, setTicks] = useState<Set<string> | null>(null); // null: the student's picked books (if any)
  const [showAll, setShowAll] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const pick = (s: FoundStudent | null) => { setFound(s); setTicks(null); setShowAll(false); };

  useEffect(() => {
    if (initialHandoverId) setHandoverRequestId(initialHandoverId);
  }, [initialHandoverId]);
  const query = found?.studentNumber ?? search;
  const list = useAsync(() => librarianService.listBooksToRelease({ search: query || undefined }), [query]);
  // The server search is a substring match, so keep only this student's own pickups.
  const studentRows = (list.data ?? []).filter((r) => !found || r.student.studentNumber.toLocaleLowerCase() === found.studentNumber.toLocaleLowerCase());

  // The student's picked books only filter what is shown; releasing still needs the librarian's own checks.
  const picked = found?.pickedRequestIds ?? null;
  const rows = useMemo(
    () => (picked && !showAll ? studentRows.filter((r) => picked.includes(r.requestId)) : studentRows),
    [picked, showAll, studentRows],
  );
  const missing = picked ? picked.filter((id) => !studentRows.some((r) => r.requestId === id)).length : 0;
  const hidden = studentRows.length - rows.length;
  const selected = ticks ?? new Set(picked ? studentRows.filter((r) => picked.includes(r.requestId)).map((r) => r.requestId) : []);
  const chosen = rows.filter((r) => selected.has(r.requestId));
  const toggle = (r: { requestId: string }, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(r.requestId); else next.delete(r.requestId);
    setTicks(next);
  };

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <StudentCodeLookup student={found} onFound={pick} onClear={() => pick(null)} />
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
            : (
              <>
                {found && (chosen.length > 0 || hidden > 0 || missing > 0) && (
                  <div className="batch-release-bar">
                    {missing > 0 && picked && (
                      <Alert kind="warn">
                        {missing} of the {picked.length} picked books {missing === 1 ? "is" : "are"} no longer waiting.
                      </Alert>
                    )}
                    {chosen.length > 0 && (
                      <Button onClick={() => setBatchOpen(true)}>Release {chosen.length} {chosen.length === 1 ? "book" : "books"}</Button>
                    )}
                    {hidden > 0 && (
                      <button type="button" className="link-btn" onClick={() => setShowAll(true)}>
                        Show all {studentRows.length} waiting for {found.firstName}
                      </button>
                    )}
                  </div>
                )}
                <RequestQueueTable
                  rows={rows}
                  onOpen={(r) => setHandoverRequestId(r.requestId)}
                  selection={found ? { selected, onToggle: toggle } : undefined}
                />
              </>
            )}
        </div>
      )}
      {batchOpen && found && (
        <BatchHandoverModal
          rows={chosen}
          onClose={() => setBatchOpen(false)}
          onCompleted={async () => { setTicks(null); await list.reload(); }}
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

export default function BooksToReleasePage() {
  return (
    <div className="page">
      <PageHero title="Books to Release" description="Approved borrowing requests and reservation offers are released here. Verify the student and copy; a loan starts only when you confirm handover." compact />
      <BooksToReleasePanel />
    </div>
  );
}