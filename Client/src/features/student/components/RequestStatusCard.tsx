import StatusBadge from "@/components/data-display/StatusBadge";
import DeskCodeButton from "./DeskCodeButton";
import type { BorrowingRequest } from "@/types";
import { formatDate } from "@/utils/formatDate";

const NOTE: Record<string, string> = {
  APPROVED: "A copy is held for you. Pick it up at the library desk before the deadline and show your library code there. This is not a loan yet.",
  RELEASE_REJECTED: "The library could not release this copy. You may request the book again.",
  CLAIMED: "Handed over. See it under My loans.",
  EXPIRED: "The pickup deadline passed and the copy was released.",
  CANCELLED: "This request was cancelled.",
};

interface Props {
  request: BorrowingRequest;
  onCancel?: (r: BorrowingRequest) => void;
}

export default function RequestStatusCard({ request: r, onCancel }: Props) {
  const cancellable = r.status === "APPROVED";
  return (
    <article className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <h3>{r.bookTitle}</h3>
        <StatusBadge status={r.status} />
      </div>
      <p className="subtle">
        Requested {formatDate(r.requestedAt)} · {r.requestedDurationDays}-day loan
        {r.pickupDeadline && r.status === "APPROVED" ? ` · Pick up by ${formatDate(r.pickupDeadline)}` : ""}
      </p>
      <p>{NOTE[r.status]}</p>
      {r.decisionReason && <p className="subtle">Note: {r.decisionReason}</p>}
      {cancellable && (
        <div className="row-actions">
          <DeskCodeButton purpose={`pick up ${r.bookTitle}`} />
          {onCancel && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCancel(r)}>
              Cancel request
            </button>
          )}
        </div>
      )}
    </article>
  );
}