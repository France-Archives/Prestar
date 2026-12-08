import { useState, type ReactNode } from "react";
import { Search, Users } from "lucide-react";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import SearchInput from "@/components/forms/SearchInput";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import * as reservationsService from "@/services/reservationsService";
import ReservationQueue from "../components/ReservationQueue";

type Tab = "active" | "closed";

export function ReservationsQueuePanel({ toolbarHeader }: { toolbarHeader?: ReactNode } = {}) {
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("active");
  const list = useAsync(() => reservationsService.listStaffReservations({ search: search || undefined }), [search]);

  const all = list.data ?? [];
  const active = all.filter((r) => r.status === "WAITING" || r.status === "OFFERED");
  const closed = all.filter((r) => r.status !== "WAITING" && r.status !== "OFFERED");
  const shown = tab === "active" ? active : closed;
  const searching = Boolean(search.trim());

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <div className="staff-search-field">
          <Search size={16} aria-hidden="true" />
          <SearchInput value={search} onChange={setSearch} placeholder="Search book, student or number…" />
        </div>
        <Tabs<Tab>
          variant="pills"
          tabs={[{ key: "active", label: "Active", count: active.length }, { key: "closed", label: "Closed", count: closed.length }]}
          active={tab}
          onChange={setTab}
          ariaLabel="Reservations queue tabs"
          idPrefix="reservations-sub"
        />
      </div>

      {list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title={searching ? "No reservations match your search" : tab === "active" ? "The waiting list is empty" : "No closed reservations"}
          text={searching ? "Try a different book title, student name, or number." : tab === "active" ? "Students who reserve unavailable books will appear here." : "Fulfilled, expired, or cancelled reservations will appear here."}
        />
      ) : (
        <div className="card staff-white-table-card">
          <ReservationQueue rows={shown} />
        </div>
      )}
    </div>
  );
}

export default function ReservationsQueuePage() {
  return (
    <div className="page">
      <PageHero title="Reservations queue" description="First-in, first-out by reservation time. An offered copy is held for 3 days, then passed to the next eligible student." compact />
      <ReservationsQueuePanel />
    </div>
  );
}