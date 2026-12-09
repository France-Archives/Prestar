import { useState } from "react";
import { Link } from "react-router-dom";
import { Clock, QrCode } from "lucide-react";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { matchesSearch, useSearchTerm } from "@/hooks/useSearchTerm";
import { useToast } from "@/hooks/useToast";
import * as borrowingService from "@/services/borrowingService";
import type { BorrowingRequest } from "@/types";
import { statusLabel } from "@/utils/constants";
import LibraryCodeCard from "../components/LibraryCodeCard";
import RequestStatusCard from "../components/RequestStatusCard";

type Tab = "open" | "closed";
const OPEN = ["PENDING", "APPROVED"];

export function MyRequestsPanel() {
  const toast = useToast();
  const list = useAsync(() => borrowingService.listMyBorrowingRequests(), []);
  const [q] = useSearchTerm(); // from the navbar search box (?q=)
  const [tab, setTab] = useState<Tab>("open");
  const [target, setTarget] = useState<BorrowingRequest | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [codeOpen, setCodeOpen] = useState(false);

  // Search runs on the loaded requests; the tab counts follow the search.
  const rows = (list.data ?? []).filter((r) => matchesSearch(q, r.bookTitle, statusLabel(r.status), r.decisionReason));
  const open = rows.filter((r) => OPEN.includes(r.status));
  const closed = rows.filter((r) => !OPEN.includes(r.status));
  const shown = tab === "open" ? open : closed;
  // Only books still ready can be picked: ticks of anything else drop out when the list reloads.
  const ready = (list.data ?? []).filter((r) => r.status === "APPROVED");
  const canPick = ready.length >= 2;
  const picked = canPick ? ready.filter((r) => ticked.has(r.id)) : [];
  const togglePick = (r: BorrowingRequest, on: boolean) =>
    setTicked((prev) => { const next = new Set(prev); if (on) next.add(r.id); else next.delete(r.id); return next; });
  const searching = Boolean(q.trim());

  const cancel = async () => {
    if (!target) return;
    await borrowingService.cancelBorrowingRequest(target.id);
    toast.success("Request cancelled. The held copy was released.");
    await list.reload();
  };

  return (
    <div className="stack">
      <Tabs<Tab>
        variant="pills"
        ariaLabel="Filter requests"
        tabs={[{ key: "open", label: "Open", count: open.length }, { key: "closed", label: "Closed", count: closed.length }]}
        active={tab}
        onChange={setTab}
      />
      {list.loading ? (
        <LoadingState rows={3} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<Clock />}
          title={searching ? "No requests match your search" : tab === "open" ? "No open requests" : "No closed requests"}
          text={
            searching
              ? "Clear the search box or check the other filter."
              : tab === "open"
                ? "Request a book from the catalog to hold a copy for pickup."
                : "Cancelled, declined, or completed requests will appear here."
          }
          action={<Link to={ROUTES.student.books} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Find books</Link>}
        />
      ) : (
        <div className={`req-cards-grid${shown.length === 1 ? " is-single" : ""}`}>
          {shown.map((r) => <RequestStatusCard
              key={r.id}
              request={r}
              onCancel={setTarget}
              onPick={canPick && r.status === "APPROVED" ? togglePick : undefined}
              picked={ticked.has(r.id)}
            />)}
        </div>
      )}
      {picked.length >= 2 && (
        <div className="req-pick-bar" role="region" aria-label="Books picked together">
          <span className="req-pick-bar__count">{picked.length} books picked</span>
          <div className="req-pick-bar__actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCodeOpen(true)}>
              <QrCode size={16} aria-hidden="true" />
              Show code for {picked.length} books
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setTicked(new Set())}>Clear</button>
          </div>
        </div>
      )}
      {codeOpen && picked.length >= 2 && (
        <Modal
          title="Your library code"
          subtitle={`For ${picked.length} books. Show this at the library desk.`}
          onClose={() => setCodeOpen(false)}
          size="sm"
          centered
          className="desk-code-dialog"
        >
          <LibraryCodeCard plain requestIds={picked.map((r) => r.id)} />
          <ul className="req-pick-list">
            {picked.map((r) => <li key={r.id}>{r.bookTitle}</li>)}
          </ul>
        </Modal>
      )}
      {target && (
        <ConfirmDialog
          title={`Cancel your request for ${target.bookTitle}?`}
          message={`The copy held for you for ${target.bookTitle} will be released.`}
          details={[{ label: "Book", value: target.bookTitle }]}
          variant="destructive"
          confirmLabel="Cancel request"
          onConfirm={cancel}
          onClose={() => setTarget(null)}
        />
      )}
    </div>
  );
}

export default function MyRequestsPage() {
  return (
    <div className="page">
      <PageHero title="My requests" description="An approved request holds a copy for pickup. It becomes a loan only after staff hand it over." compact />
      <MyRequestsPanel />
    </div>
  );
}