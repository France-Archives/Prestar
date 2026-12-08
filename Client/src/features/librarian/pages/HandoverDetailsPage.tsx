import { useParams } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
import BookCover from "@/features/books/components/BookCover";
import Card from "@/components/ui/Card";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import StatusBadge from "@/components/data-display/StatusBadge";
import Timeline from "@/components/data-display/Timeline";
import PageHero from "@/components/layout/PageHero";
import Breadcrumbs from "@/components/navigation/Breadcrumbs";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as librarianService from "@/services/librarianService";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";
import HandoverChecklist from "../components/HandoverChecklist";

export default function HandoverDetailsPage() {
  const { requestId = "" } = useParams();
  const details = useAsync(() => librarianService.getHandoverDetails(requestId), [requestId]);

  if (details.loading && !details.data) return <div className="page"><LoadingState rows={4} /></div>;
  if (details.error || !details.data) return <div className="page"><ErrorState message={details.error ?? "Request not found."} onRetry={() => void details.reload()} /></div>;
  const { item, request, attempts } = details.data;
  const coverUrl =
    (item?.book as { coverImageUrl?: string | null } | undefined)?.coverImageUrl
    ?? (request as { coverImageUrl?: string | null }).coverImageUrl
    ?? null;

  return (
    <div className="page handover-page">
      <Breadcrumbs items={[{ label: "Requests", to: `${ROUTES.staff.requests}?tab=release` }, { label: "Handover" }]} />
      <PageHero title={request.bookTitle} description={`Requested by ${request.student.firstName} ${request.student.lastName} (${request.student.studentNumber})`} />
      <div className="stack">
        <div className="handover-grid">
          <Card title="Request summary" className="handover-request-card">
            <div className="handover-summary__cover-stage">
              <BookCover src={coverUrl} title={request.bookTitle} className="handover-summary__cover" />
            </div>
            <div className="handover-summary__meta">
              <StatusBadge status={request.status} />
              <strong className="handover-summary__title">{request.bookTitle}</strong>
              <span className="subtle handover-summary__student">
                {request.student.firstName} {request.student.lastName} · {request.student.studentNumber}
              </span>
            </div>
            <dl className="kv">
              <div><dt>Assigned copy</dt><dd>{request.copy?.barcode ?? "Not assigned yet"}</dd></div>
              <div><dt>Loan duration</dt><dd>{request.requestedDurationDays ? `${request.requestedDurationDays} days` : "Not provided yet"}</dd></div>
              <div><dt>Requested</dt><dd>{formatDate(request.requestedAt)}</dd></div>
              <div><dt>Pickup deadline</dt><dd>{request.pickupDeadline ? formatDate(request.pickupDeadline) : "—"}</dd></div>
              {request.decisionReason && <div className="handover-summary__note"><dt>Note</dt><dd>{request.decisionReason}</dd></div>}
            </dl>
          </Card>
          {item ? (
            <HandoverChecklist item={item} onChanged={() => void details.reload()} />
          ) : (
            <Alert kind="info">This request is {statusLabel(request.status).toLowerCase()} and is no longer awaiting release.</Alert>
          )}
        </div>
        {details.data.attemptsAvailable && (
          <Card title="Handover history" note="Every check, hold, rejection and claim is recorded.">
            <Timeline
              empty="No handover attempts yet."
              items={attempts.map((a) => ({
                id: a.id,
                title: statusLabel(a.action),
                meta: `${a.staffName} · ${formatDate(a.createdAt)}${a.reasonCode ? ` · ${a.reasonCode}` : ""}`,
                detail: a.notes,
              }))}
            />
          </Card>
        )}
      </div>
    </div>
  );
}