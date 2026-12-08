import Alert from "@/components/feedback/Alert";
import Card from "@/components/ui/Card";
import StatusBadge from "@/components/data-display/StatusBadge";
import type { CorSummary } from "@/types";
import { daysUntil, formatDate } from "@/utils/formatDate";

const MESSAGE: Record<string, string> = {
  APPROVED: "Your COR is approved for the current term. You can borrow, reserve and renew.",
  PENDING: "Your COR is waiting for review. You cannot borrow until it is approved.",
  REJECTED: "Your COR was not approved. Upload a corrected document.",
  EXPIRED: "Your COR has expired. Submit a COR for the current term to borrow again.",
  NOT_YET_EFFECTIVE: "Your approved COR is for a later term and is not in effect yet.",
  SUPERSEDED: "Your earlier COR was replaced by a newer submission.",
};

// Browsing, history, profile and notifications always stay available. Only NEW borrowing, reservations and renewals need a COR.
export default function CORStatusCard({ cor }: { cor: CorSummary }) {
  const message = MESSAGE[cor.status];
  const rejectionReason = cor.latest?.status === "REJECTED" ? cor.latest.rejectionReason : null;
  const deadline = cor.currentTerm?.corDeadline ?? null;
  const deadlineDays = deadline ? daysUntil(deadline) : null;
  const deadlinePassed = deadlineDays !== null && deadlineDays < 0;
  const showLateSubmitNote = Boolean(
    deadline
    && deadlinePassed
    && cor.status !== "APPROVED"
    && cor.status !== "PENDING",
  );
  const note = !cor.currentTerm
    ? "No active academic term"
    : deadline && !deadlinePassed
      ? `${cor.currentTerm.name} · Submit by ${formatDate(deadline)}`
      : cor.currentTerm.name;
  const hasBody = Boolean(message || rejectionReason || showLateSubmitNote);

  return (
    <Card
      title="Current term status"
      note={note}
      actions={<StatusBadge status={cor.status} />}
    >
      {hasBody && (
        <div className="stack" style={{ gap: 8 }}>
          {message && <p className="subtle">{message}</p>}
          {showLateSubmitNote && deadline && (
            <Alert kind="warn">
              Deadline passed {formatDate(deadline)}. You can still submit; staff will review it.
            </Alert>
          )}
          {rejectionReason && (
            <p className="subtle"><strong>Rejection reason:</strong> {rejectionReason}</p>
          )}
        </div>
      )}
    </Card>
  );
}
