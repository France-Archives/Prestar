import { useState } from "react";
import { useNavigate } from "react-router-dom";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as librarianService from "@/services/librarianService";
import RequestQueueTable from "../components/RequestQueueTable";

export function BooksToReleasePanel() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const list = useAsync(() => librarianService.listBooksToRelease({ search: search || undefined }), [search]);

  return (
    <div className="panel-content">
      <div className="toolbar" style={{ marginTop: 0 }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search student, number, book or barcode…" />
      </div>
      {list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card">
          <RequestQueueTable rows={list.data ?? []} onOpen={(r) => navigate(ROUTES.staff.handover(r.requestId))} />
        </div>
      )}
    </div>
  );
}

export default function BooksToReleasePage() {
  return (
    <div className="page">
      <PageHero eyebrow="Circulation" title="Books to Release" description="Approved borrowing requests and reservation offers are released here. Verify the student and copy; a loan starts only when you confirm handover." leading={<BackButton fallback={ROUTES.staff.dashboard} />} compact />
      <BooksToReleasePanel />
    </div>
  );
}