import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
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
  const [searchParams] = useSearchParams();
  const [found, setFound] = useState<FoundStudent | null>(null);
  const [handoverRequestId, setHandoverRequestId] = useState<string | null>(initialHandoverId ?? null);

  const [ticks, setTicks] = useState<Set<string> | null>(null); // null: the student's picked books (if any)
  const [batchOpen, setBatchOpen] = useState(false);
  const [wrongCode, setWrongCode] = useState(false); // a return QR was scanned here
  const pick = (s: FoundStudent | null) => {
    setWrongCode(s?.kind === "RETURN");
    setFound(s?.kind === "PICKUP" ? s : null);
    setTicks(null);
  };

  useEffect(() => {
    if (initialHandoverId) setHandoverRequestId(initialHandoverId);
  }, [initialHandoverId]);
  const query = found?.studentNumber ?? search;
  const list = useAsync(() => librarianService.listBooksToRelease({ search: query || undefined }), [query]);
  // The server search is a substring match, so keep only this student's own pickups.
  const studentRows = (list.data ?? []).filter((r) => !found || r.student.studentNumber.toLocaleLowerCase() === found.studentNumber.toLocaleLowerCase());

  // A pickup QR shows only the books in it; releasing still needs the librarian's own checks.
  const picked = found?.requestIds ?? null;
  const rows = useMemo(
    () => (picked ? studentRows.filter((r) => picked.includes(r.requestId)) : studentRows),
    [picked, studentRows],
  );
  const missing = picked ? picked.filter((id) => !studentRows.some((r) => r.requestId === id)).length : 0;
  const selected = ticks ?? new Set(rows.map((r) => r.requestId));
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
        <StudentCodeLookup student={found} onFound={pick} onClear={() => pick(null)} initialCode={searchParams.get("code")} />
        <div className="staff-search-field">
          <Search size={16} aria-hidden="true" />
          <SearchInput value={search} onChange={setSearch} placeholder="Search student, number, book or barcode…" />
        </div>
        <p className="subtle" style={{ margin: 0, fontSize: "0.84rem" }}>
          Approved copies stay here until you hand them over. The loan starts at handover.
        </p>
      </div>
      {wrongCode ? (
        <Alert kind="warn">This code is for returning books. Use Loans and returns.</Alert>
      ) : list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card staff-white-table-card staff-requests-table-card">
          {found && rows.length === 0
            ? <p className="card-pad subtle">No books waiting for {found.firstName} {found.lastName}.</p>
            : (
              <>
                {found && (chosen.length > 0 || missing > 0) && (
                  <div className="batch-release-bar">
                    {missing > 0 && picked && (
                      <Alert kind="warn">
                        {missing} of the {picked.length} picked books {missing === 1 ? "is" : "are"} no longer waiting.
                      </Alert>
                    )}
                    {chosen.length > 0 && (
                      <Button onClick={() => setBatchOpen(true)}>Release {chosen.length} {chosen.length === 1 ? "book" : "books"}</Button>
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