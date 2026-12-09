import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  FileQuestion,
  FileText,
  RotateCw,
  ZoomIn,
} from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { SelectField, TextareaField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import StatusBadge from "@/components/data-display/StatusBadge";
import { useToast } from "@/hooks/useToast";
import * as verificationService from "@/services/verificationService";
import type { StaffCorVerification } from "@/types";
import { describeError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";

interface CORReviewPanelProps {
  item: StaffCorVerification;
  onClose: () => void;
  onDone: () => void;
}

const REJECTION_REASONS = [
  "Blurry or unreadable",
  "Wrong semester or term",
  "Incomplete or cropped",
  "Not a valid COR",
  "Name mismatch",
  "Other",
] as const;

// COR review needs Admin or a Librarian with the COR_REVIEW permission (enforced by the backend).
export default function CORReviewPanel({ item, onClose, onDone }: CORReviewPanelProps) {
  const toast = useToast();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reviewConfirmation, setReviewConfirmation] = useState<"approve" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Document preview state
  const [docUrl, setDocUrl] = useState<string | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docFileName, setDocFileName] = useState<string>(item.originalFileName || "");
  const [isPdf, setIsPdf] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [, setImageLoaded] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const pending = item.status === "PENDING";
  const termEnded = item.termStatus === "COMPLETED";
  const hasFile = Boolean(item.originalFileName && item.originalFileName !== "Not provided yet");
  const rawDocumentUrl = verificationService.getCorDocumentRawUrl(item.id);

  const confirmRejection = () => {
    const nextReasonError = reason ? null : "Choose a reason for rejection.";
    const nextMessageError = reason === "Other" && !message.trim()
      ? "Add a message when the reason is Other."
      : null;
    setReasonError(nextReasonError);
    setMessageError(nextMessageError);
    if (!nextReasonError && !nextMessageError) setReviewConfirmation("reject");
  };

  const loadDocument = useCallback(async () => {
    if (!hasFile) {
      setDocUrl(null);
      setDocLoading(false);
      return;
    }

    setDocLoading(true);
    setDocError(null);
    setImageError(false);
    setImageLoaded(false);

    try {
      const info = await verificationService.getCorDocumentInfo(item.id);
      if (info.fileName) {
        setDocFileName(info.fileName);
      }
      const pdf = Boolean(
        info.mimeType?.toLowerCase().includes("pdf") ||
        info.fileName?.toLowerCase().endsWith(".pdf") ||
        item.originalFileName?.toLowerCase().endsWith(".pdf")
      );
      setIsPdf(pdf);

      if (info.url) {
        setDocUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return info.url!;
        });
        // If non-PDF file payload is smaller than 64 bytes, it is a corrupted/truncated stub file
        if (!pdf && info.fileSize !== undefined && info.fileSize < 64) {
          setImageError(true);
        }
      }
    } catch (e) {
      setDocError(describeError(e) || "Could not load the COR photo. The file may be missing from the server.");
    } finally {
      setDocLoading(false);
    }
  }, [hasFile, item.id, item.originalFileName]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  useEffect(() => {
    return () => {
      if (docUrl) URL.revokeObjectURL(docUrl);
    };
  }, [docUrl]);

  // Escape key listener for the zoomed lightbox view (capture phase to intercept before Modal)
  useEffect(() => {
    if (!zoomed) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setZoomed(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [zoomed]);

  const run = async (kind: "approve" | "reject") => {
    if (kind === "reject" && (!reason || (reason === "Other" && !message.trim()))) {
      confirmRejection();
      throw new Error("Choose a rejection reason and complete the message when required.");
    }
    setBusy(kind);
    setError(null);
    try {
      if (kind === "approve") await verificationService.approveCor(item.id);
      else {
        const rejectionReason = message.trim() ? `${reason}: ${message.trim()}` : reason;
        await verificationService.rejectCor(item.id, { reason: rejectionReason });
      }
      toast.success(kind === "approve" ? "COR approved." : "COR rejected. The student can resubmit.");
      onDone();
      onClose();
    } catch (e) {
      setError(describeError(e));
      setBusy(null);
      throw e;
    }
  };

  return (
    <>
      <Modal
        title="Review COR"
        subtitle="Check that the photo matches the student's details."
        size="lg"
        className="cor-review-modal"
        onClose={busy ? () => undefined : onClose}
        footer={
          pending ? (
            <>
              <Button
                variant="ghost"
                onClick={rejecting ? () => setRejecting(false) : onClose}
                disabled={busy !== null}
              >
                {rejecting ? "Cancel" : "Close"}
              </Button>
              {!rejecting ? (
                <Button
                  variant="danger-outline"
                  onClick={() => setRejecting(true)}
                  disabled={busy !== null}
                >
                  Reject…
                </Button>
              ) : (
                <Button
                  variant="danger-solid"
                  onClick={confirmRejection}
                  loading={busy === "reject"}
                >
                  Confirm rejection
                </Button>
              )}
              {!termEnded && (
                <Button
                  onClick={() => setReviewConfirmation("approve")}
                  loading={busy === "approve"}
                  disabled={rejecting}
                >
                  Approve
                </Button>
              )}
            </>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
          )
        }
      >
        <div className="cor-review-grid">
          {/* Left Column: Compact Student Details Card + Rejection Form */}
          <div className="cor-review-left">
            <div className="cor-review-card cor-review-details-card">
              <div className="cor-review-student-head">
                <div className="cor-review-student-id">
                  <strong>{item.student.name}</strong>
                  {item.student.studentNumber && (
                    <span className="subtle">{item.student.studentNumber}</span>
                  )}
                </div>
                <div className="row-actions" style={{ gap: 6 }}>
                  <StatusBadge status={item.status} />
                  {pending && termEnded && <span className="badge badge-warn">Term ended</span>}
                </div>
              </div>

              <dl className="cor-review-details">
                {item.student.email && (
                  <div>
                    <dt>Email</dt>
                    <dd className="cor-review-email" title={item.student.email}>
                      {item.student.email}
                    </dd>
                  </div>
                )}
                {(item.student.college || item.student.course) && (
                  <div className="cor-review-college-course">
                    {item.student.college && (
                      <div>
                        <dt>College</dt>
                        <dd>{item.student.college}</dd>
                      </div>
                    )}
                    {item.student.course && (
                      <div>
                        <dt>Course</dt>
                        <dd>{item.student.course}</dd>
                      </div>
                    )}
                  </div>
                )}
                {(item.student.yearLevel != null || item.student.studentType) && (
                  <div>
                    <dt>Level / Type</dt>
                    <dd>
                      {[
                        item.student.yearLevel != null ? `Year ${item.student.yearLevel}` : null,
                        item.student.studentType,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Term</dt>
                  <dd>{item.termName}</dd>
                </div>
                <div>
                  <dt>Submitted</dt>
                  <dd>{formatDate(item.submittedAt)}</dd>
                </div>
                {item.effectiveFrom && item.validUntil && (
                  <div>
                    <dt>Valid</dt>
                    <dd>
                      {formatDate(item.effectiveFrom)} – {formatDate(item.validUntil)}
                    </dd>
                  </div>
                )}
                {item.reviewer && (
                  <div>
                    <dt>Reviewed by</dt>
                    <dd>
                      {item.reviewer.name} {item.reviewer.role ? `(${item.reviewer.role})` : ""}
                    </dd>
                  </div>
                )}
                {item.reviewedAt && (
                  <div>
                    <dt>Reviewed on</dt>
                    <dd>{formatDate(item.reviewedAt)}</dd>
                  </div>
                )}
                {item.rejectionReason && (
                  <div>
                    <dt>Rejection reason</dt>
                    <dd>{item.rejectionReason}</dd>
                  </div>
                )}
              </dl>
            </div>

            {pending && rejecting && (
              <div className="cor-review-reject-box">
                <SelectField
                  label="Reason"
                  value={reason}
                  error={reasonError}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setReasonError(null);
                    setMessageError(null);
                  }}
                  required
                >
                  <option value="">Choose a reason</option>
                  {REJECTION_REASONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </SelectField>
                <TextareaField
                  label="Message"
                  hint="Optional, except when the reason is Other."
                  value={message}
                  error={messageError}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    setMessageError(null);
                  }}
                  required={reason === "Other"}
                />
              </div>
            )}

            {error && (
              <div style={{ marginTop: 12 }}>
                <Alert kind="error">{error}</Alert>
              </div>
            )}
          </div>

          {/* Right Column: Equal-height Photo Card with toolbar as top row */}
          <div className="cor-review-card cor-review-photo">
            <div className="cor-review-photo__toolbar">
              <span
                className="cor-review-filename"
                title={docFileName || item.originalFileName || "Certificate of Registration"}
              >
                <FileText size={14} aria-hidden="true" />
                {docFileName || item.originalFileName || "Certificate of Registration"}
              </span>
              <div className="cor-review-photo__tools">
                {docUrl && !imageError && !docError && !isPdf && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setZoomed(true)}
                    title="Enlarge preview"
                  >
                    <ZoomIn size={14} aria-hidden="true" />
                    Enlarge
                  </Button>
                )}
                {docUrl && !imageError && !docError && (
                  <a
                    href={docUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-sm cor-review-icon-link"
                    aria-label="Open in new tab"
                    title="Open in new tab"
                    style={{ textDecoration: "none" }}
                  >
                    <ExternalLink size={15} aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>

            <div className="cor-review-photo__frame">
              {!hasFile ? (
                <div className="cor-review-empty-card">
                  <div className="cor-review-empty-icon">
                    <FileQuestion size={36} aria-hidden="true" />
                  </div>
                  <p className="cor-review-empty-title">No COR file uploaded</p>
                  <p className="cor-review-empty-desc">
                    The student submitted this record without an attached document.
                  </p>
                </div>
              ) : docLoading ? (
                <div className="cor-review-skeleton" aria-label="Loading document preview…">
                  <div className="cor-review-skeleton__doc">
                    <div className="cor-review-skeleton__line" style={{ width: "60%" }} />
                    <div className="cor-review-skeleton__line" style={{ width: "85%" }} />
                    <div className="cor-review-skeleton__line" style={{ width: "70%" }} />
                    <div
                      className="cor-review-skeleton__line"
                      style={{ width: "90%", marginTop: "auto" }}
                    />
                  </div>
                  <span className="cor-review-skeleton__text">Loading COR document…</span>
                </div>
              ) : docError || imageError ? (
                <div className="cor-review-error-card">
                  <div className="cor-review-error-icon">
                    <AlertCircle size={32} aria-hidden="true" />
                  </div>
                  <p className="cor-review-error-title">Could not load the COR photo.</p>
                  <p className="cor-review-error-desc">
                    The file may be missing from the server or corrupted.
                  </p>
                  <div className="cor-review-error-actions">
                    <Button size="sm" variant="secondary" onClick={() => void loadDocument()}>
                      <RotateCw size={14} aria-hidden="true" />
                      Retry
                    </Button>
                    <a
                      href={docUrl || rawDocumentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost btn-sm"
                      style={{ textDecoration: "none" }}
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      Open in new tab
                    </a>
                  </div>
                </div>
              ) : isPdf && docUrl ? (
                <div className="cor-review-pdf-container">
                  <object
                    data={docUrl}
                    type="application/pdf"
                    className="cor-review-pdf-object"
                    title={`Certificate of Registration of ${item.student.name}`}
                  >
                    <div className="cor-review-pdf-fallback">
                      <p>PDF preview is not supported directly in this browser.</p>
                      <a
                        href={docUrl}
                        download={docFileName || "cor_document.pdf"}
                        className="btn btn-secondary btn-sm"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Download / View PDF ↗
                      </a>
                    </div>
                  </object>
                </div>
              ) : docUrl ? (
                <div className="cor-review-photo__image">
                  <button
                    type="button"
                    className="cor-review-photo__zoom-btn"
                    onClick={() => setZoomed(true)}
                    title="Click to zoom / inspect document"
                    aria-label={`Enlarge Certificate of Registration of ${item.student.name}`}
                  >
                    <img
                      src={docUrl}
                      alt={`Certificate of Registration of ${item.student.name}`}
                      className="cor-review-photo__img"
                      onLoad={() => setImageLoaded(true)}
                      onError={() => setImageError(true)}
                    />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {reviewConfirmation && (
          <ConfirmDialog
            title={
              reviewConfirmation === "approve"
                ? `Approve ${item.student.name}'s COR?`
                : `Reject ${item.student.name}'s COR?`
            }
            message={
              reviewConfirmation === "approve"
                ? `This approves the Certificate of Registration for ${item.termName}.`
                : `This rejects the Certificate of Registration for ${item.termName}; the student will need to resubmit.`
            }
            details={[
              { label: "Student", value: item.student.name },
              { label: "Term", value: item.termName },
            ]}
            variant={reviewConfirmation === "reject" ? "destructive" : "positive"}
            confirmLabel={reviewConfirmation === "approve" ? "Approve COR" : "Reject COR"}
            onClose={() => setReviewConfirmation(null)}
            onConfirm={() => run(reviewConfirmation)}
          />
        )}
      </Modal>

      {/* Enlarged COR Preview using shared Modal shell */}
      {zoomed && docUrl && !isPdf && (
        <Modal
          title="Certificate of Registration"
          subtitle={item.student.name}
          size="lg"
          className="cor-lightbox-modal"
          onClose={() => setZoomed(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setZoomed(false)}>
                Close
              </Button>
              <a
                href={docUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{ textDecoration: "none", color: "#fff" }}
              >
                <ExternalLink size={15} aria-hidden="true" />
                Open in new tab
              </a>
            </>
          }
        >
          <div className="cor-lightbox-stage">
            <img
              src={docUrl}
              alt={`Certificate of Registration of ${item.student.name}`}
              className="cor-lightbox-img"
            />
          </div>
        </Modal>
      )}
    </>
  );
}