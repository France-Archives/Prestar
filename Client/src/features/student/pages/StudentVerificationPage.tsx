import { useState } from "react";
import { Link } from "react-router-dom";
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
  const canUpload = (
    !summary.loading
    && !summary.error
    && summary.data?.status !== "PENDING"
    && summary.data?.status !== "APPROVED"
  );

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

  const columns: Column<CorVerification>[] = [
    { key: "termName", header: "Term" },
    { key: "originalFileName", header: "File" },
    { key: "submittedAt", header: "Submitted", render: (c) => formatDate(c.submittedAt) },
    { key: "status", header: "Status", render: (c) => <StatusBadge status={c.status} /> },
    { key: "validity", header: "Valid", render: (c) => (c.effectiveFrom && c.validUntil ? `${formatDate(c.effectiveFrom)} – ${formatDate(c.validUntil)}` : "—") },
    { key: "rejectionReason", header: "Reason", render: (c) => c.rejectionReason ?? "—" },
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
      <PageHero title="Registration (COR)" description="A COR is submitted once per academic term and reviewed by authorized staff." compact actions={canUpload ? <Link to={ROUTES.student.uploadCor} className="btn btn-primary" style={{ textDecoration: "none", color: "#fff" }}>Upload COR</Link> : undefined} />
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
                  actionLabel="Update COR"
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
              ) : isPending || isNotYetEffective ? (
                <AttentionBanner
                  level="warning"
                  title={isPending ? "COR pending staff review" : "COR not yet effective"}
                >
                  {isPending
                    ? "You already submitted your COR for this term. New borrowing unlocks once staff approve it; existing loans are not affected."
                    : "Your approved COR applies to an upcoming term and is not active yet."}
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
              <CORStatusCard cor={cor} />
            </>
          );
        })()}
        <h2>Submission history</h2>
        {history.loading ? <LoadingState rows={3} /> : history.error ? <ErrorState message={history.error} onRetry={() => void history.reload()} /> : (
          <div className="card"><DataTable columns={columns} rows={history.data ?? []} rowKey={(c) => c.id} empty="No COR submitted yet." /></div>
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