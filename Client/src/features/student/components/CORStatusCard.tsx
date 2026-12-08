import Card from "@/components/ui/Card";
import StatusBadge from "@/components/data-display/StatusBadge";
import type { CorSummary } from "@/types";
import { formatDate } from "@/utils/formatDate";

const MESSAGE: Record<string, string> = {
  APPROVED: "Your COR is approved for the current term. You can borrow, reserve and renew.",
  PENDING: "Your COR is waiting for review. You cannot borrow until it is approved.",
  REJECTED: "Your COR was not approved. Upload a corrected document.",
  MISSING: "Submit your COR for the current term to start borrowing.",
  EXPIRED: "Your COR has expired. Submit a COR for the current term to borrow again.",
  NOT_YET_EFFECTIVE: "Your approved COR is for a later term and is not in effect yet.",
  SUPERSEDED: "Your earlier COR was replaced by a newer submission.",
};

// Browsing, history, profile and notifications always stay available. Only NEW borrowing, reservations and renewals need a COR.
export default function CORStatusCard({ cor }: { cor: CorSummary }) {
  return (
    <Card
      title="Current term status"
      note={cor.currentTerm ? `${cor.currentTerm.name} · COR deadline ${formatDate(cor.currentTerm.corDeadline)}` : "No active academic term"}
      actions={<StatusBadge status={cor.status} />}
    >
      <div className="stack" style={{ gap: 8 }}>
        <p className="subtle">{MESSAGE[cor.status] ?? "Check your COR status."}</p>
        {cor.latest?.status === "REJECTED" && cor.latest.rejectionReason && (
          <p className="subtle"><strong>Rejection reason:</strong> {cor.latest.rejectionReason}</p>
        )}
      </div>
    </Card>
  );
}
