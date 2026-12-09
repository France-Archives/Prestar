import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import AttentionBanner from "@/components/feedback/AttentionBanner";
import Button from "@/components/common/Button";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import StatusBadge from "@/components/data-display/StatusBadge";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as verificationService from "@/services/verificationService";
import type { CorVerification } from "@/types";
import { daysUntil, formatDate } from "@/utils/formatDate";
import CORStatusCard from "../components/CORStatusCard";

export default function StudentVerificationPage() {
  const summary = useAsync(() => verificationService.getMyCorSummary(), []);
  const history = useAsync(() => verificationService.listMyVerifications(), []);
  const [docModal, setDocModal] = useState<{ url: string | null; note?: string; name: string } | null>(null);
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);

  const viewDoc = async (c: CorVerification) => {
    setLoadingDocId(c.id);
    try {
      const info = await verificationService.getMyCorDocumentInfo(c.id);
      if (info.simulated) {
        setDocModal({ url: null, note: `${info.fileName}: Demo mode (simulated document).`, name: c.termName });
      } else if (info.url) {
        setDocModal({ url: info.url, name: c.termName });
      }
    } catch {
      setDocModal({ url: null, note: "Could not load document preview.", name: c.termName });
    } finally {
      setLoadingDocId(null);
    }
  };

  const historyRows = history.data ?? [];
  const hasValid = historyRows.some((c) => Boolean(c.effectiveFrom && c.validUntil));
  const hasReason = historyRows.some((c) => Boolean(c.rejectionReason?.trim()));

  const columns: Column<CorVerification>[] = [
    { key: "termName", header: "Term" },
    { key: "originalFileName", header: "File" },
    { key: "submittedAt", header: "Submitted", render: (c) => formatDate(c.submittedAt) },
    { key: "status", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
    ...(hasValid
      ? [{ key: "validity", header: "Valid", render: (c: CorVerification) => (c.effectiveFrom && c.validUntil ? `${formatDate(c.effectiveFrom)} – ${formatDate(c.validUntil)}` : "—") }]
      : []),
    ...(hasReason
      ? [{ key: "rejectionReason", header: "Reason", render: (c: CorVerification) => c.rejectionReason ?? "—" }]
      : []),
    {
      key: "actions",
      header: "",
      render: (c) => (
        <Button size="sm" variant="ghost" onClick={() => void viewDoc(c)} loading={loadingDocId === c.id}>
          View photo
        </Button>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHero
        title="Registration (COR)"
        description="Submit your COR once per term to borrow books."
        compact
      />
      <div className="stack">
        {summary.loading ? (
          <LoadingState rows={2} />
        ) : summary.error || !summary.data ? (
          <ErrorState message={summary.error ?? ""} onRetry={() => void summary.reload()} />
        ) : (() => {
          const cor = summary.data;
          const isApproved = cor.status === "APPROVED";
          const isPending = cor.status === "PENDING";
          const isNotYetEffective = cor.status === "NOT_YET_EFFECTIVE";
          const isUrgent = !isApproved && !isPending && !isNotYetEffective;
          const deadlineDays = cor.currentTerm?.corDeadline ? daysUntil(cor.currentTerm.corDeadline) : null;
          const deadlineSoon = deadlineDays !== null && deadlineDays >= 0 && deadlineDays <= 7;
          const urgentTitle =
            cor.status === "EXPIRED"
              ? "Your COR has expired"
              : cor.status === "REJECTED"
                ? "Your COR was rejected"
                : "Registration (COR) required";
          const reason = cor.latest?.status === "REJECTED" ? cor.latest.rejectionReason : null;

          return (
            <>
              {isUrgent ? (
                <AttentionBanner
                  level="urgent"
                  title={urgentTitle}
                  actionLabel={cor.status === "MISSING" || !cor.latest ? "Upload COR" : "Update COR"}
                  actionTo={ROUTES.student.uploadCor}
                >
                  {reason ? (
                    <>
                      <strong>Reason:</strong> {reason}. Upload a corrected COR to borrow, reserve, or renew books. Existing loans are not affected.
                    </>
                  ) : (
                    "Upload a valid COR for this term to borrow, reserve, or renew books. Existing loans and due dates are not changed."
                  )}
                </AttentionBanner>
              ) : isPending ? (
                <AttentionBanner
                  level="warning"
                  title="Waiting for staff review"
                >
                  {cor.currentTerm
                    ? `${cor.currentTerm.name} · You can borrow once it's approved.`
                    : "You can borrow once it's approved."}
                </AttentionBanner>
              ) : isNotYetEffective ? (
                <AttentionBanner
                  level="warning"
                  title="COR not yet effective"
                >
                  Your approved COR applies to an upcoming term and is not active yet.
                </AttentionBanner>
              ) : (
                <AttentionBanner
                  level={deadlineSoon ? "warning" : "success"}
                  title={deadlineSoon ? "COR approved — term deadline approaching" : "COR approved for this term"}
                  compact={!deadlineSoon}
                >
                  {cor.currentTerm
                    ? `Active for ${cor.currentTerm.name} (deadline ${formatDate(cor.currentTerm.corDeadline)}). You can borrow, reserve, and renew books.`
                    : "Your registration is approved. You can borrow, reserve, and renew books."}
                </AttentionBanner>
              )}
              {!isPending && <CORStatusCard cor={cor} />}
            </>
          );
        })()}
        <h2>Submission history</h2>
        {history.loading ? (
          <LoadingState rows={3} />
        ) : history.error ? (
          <ErrorState message={history.error} onRetry={() => void history.reload()} />
        ) : (
          <>
            <div className="card cor-history-table">
              <DataTable columns={columns} rows={historyRows} rowKey={(c) => c.id} empty="No COR submitted yet." />
            </div>
            <div className="cor-history-cards">
              {historyRows.length === 0 ? (
                <div className="card card-pad">
                  <p className="subtle" style={{ margin: 0, textAlign: "center" }}>No COR submitted yet.</p>
                </div>
              ) : (
                historyRows.map((c) => (
                  <article key={c.id} className="card card-pad cor-history-card">
                    <div className="cor-history-card__top">
                      <strong>{c.termName}</strong>
                      <StatusBadge status={c.status} />
                    </div>
                    <dl className="cor-history-card__meta">
                      <div>
                        <dt>File</dt>
                        <dd>{c.originalFileName}</dd>
                      </div>
                      <div>
                        <dt>Submitted</dt>
                        <dd>{formatDate(c.submittedAt)}</dd>
                      </div>
                      {hasValid && (
                        <div>
                          <dt>Valid</dt>
                          <dd>{c.effectiveFrom && c.validUntil ? `${formatDate(c.effectiveFrom)} – ${formatDate(c.validUntil)}` : "—"}</dd>
                        </div>
                      )}
                      {hasReason && (
                        <div>
                          <dt>Reason</dt>
                          <dd>{c.rejectionReason ?? "—"}</dd>
                        </div>
                      )}
                    </dl>
                    <div className="cor-history-card__actions">
                      <Button size="sm" variant="ghost" onClick={() => void viewDoc(c)} loading={loadingDocId === c.id}>
                        View photo
                      </Button>
                    </div>
                  </article>
                ))
              )}
            </div>
          </>
        )}
      </div>

      {docModal && (
        <Modal
          title={`COR Photo · ${docModal.name}`}
          wide
          onClose={() => {
            if (docModal.url) URL.revokeObjectURL(docModal.url);
            setDocModal(null);
          }}
          footer={
            <Button variant="ghost" onClick={() => {
              if (docModal.url) URL.revokeObjectURL(docModal.url);
              setDocModal(null);
            }}>
              Close
            </Button>
          }
        >
          {docModal.note && <Alert kind="info">{docModal.note}</Alert>}
          {docModal.url && (
            <div
              style={{
                borderRadius: 8,
                overflow: "hidden",
                border: "1px solid var(--color-line, #e2e8f0)",
                backgroundColor: "#000",
                maxHeight: 520,
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <img
                src={docModal.url}
                alt="Submitted Certificate of Registration"
                style={{ maxWidth: "100%", maxHeight: 520, objectFit: "contain" }}
              />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}