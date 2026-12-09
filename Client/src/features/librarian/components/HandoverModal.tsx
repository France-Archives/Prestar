import { useEffect, useState } from "react";
import { AlertTriangle, BookOpen, Check, PackageCheck } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import StatusBadge from "@/components/data-display/StatusBadge";
import { CheckboxField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import BookCover from "@/features/books/components/BookCover";
import { BookStepTracker, type TrackerStep } from "@/features/student/components/BookTracker";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { PenaltyCheck } from "@/types";
import { statusLabel } from "@/utils/constants";
import { describeError, toApiError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";
import ActionReasonDialog, { REJECT_REASONS } from "./ActionReasonDialog";
import CopyCodeField, { copyCodeMatches } from "./CopyCodeField";
import PenaltySummary from "./PenaltySummary";

export interface HandoverModalProps {
  requestId: string;
  onClose: () => void;
  onCompleted: () => void | Promise<void>;
}

export default function HandoverModal({ requestId, onClose, onCompleted }: HandoverModalProps) {
  const toast = useToast();
  const details = useAsync(() => librarianService.getHandoverDetails(requestId), [requestId]);
  const [check, setCheck] = useState<PenaltyCheck | null>(null);
  const [idOk, setIdOk] = useState(false);
  const [copyCode, setCopyCode] = useState("");
  const [busy, setBusy] = useState<"check" | "claim" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"reject" | null>(null);
  const [confirmClaim, setConfirmClaim] = useState(false);

  // Reset form state whenever opened for a different request.
  useEffect(() => {
    setCheck(null);
    setIdOk(false);
    setCopyCode("");
    setBusy(null);
    setError(null);
    setDialog(null);
    setConfirmClaim(false);
  }, [requestId]);

  const data = details.data;
  const item = data?.item ?? null;
  const request = data?.request ?? null;
  const coverUrl =
    (item?.book as { coverImageUrl?: string | null } | undefined)?.coverImageUrl
    ?? (request as { coverImageUrl?: string | null } | null)?.coverImageUrl
    ?? null;

  const isPending = busy !== null || (details.loading && !data);
  const assignedBarcodes = item?.copies && item.copies.length > 0
    ? item.copies.map((c) => c.barcode).filter(Boolean)
    : item?.copy.barcode
      ? [item.copy.barcode]
      : [];
  const copyOk = assignedBarcodes.some((bc) => copyCodeMatches(copyCode, bc));
  const quantity = item?.quantity ?? request?.quantity ?? 1;
  const eligible = Boolean(check?.eligible);
  const canConfirm = Boolean(item) && eligible && idOk && copyOk;

  const checkSteps = [
    { label: "Check penalties", state: !check ? "current" : eligible ? "done" : "blocked" },
    { label: "Verify ID & copy", state: !check ? "pending" : !eligible ? "blocked" : idOk && copyOk ? "done" : "current" },
    { label: "Confirm handover", state: !check ? "pending" : !eligible ? "blocked" : canConfirm ? "current" : "pending" },
  ] as const;

  const runCheck = async () => {
    if (!item) return;
    setBusy("check");
    setError(null);
    try {
      setCheck(await librarianService.checkHandoverEligibility(item.requestId));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!item) return;
    setBusy("claim");
    setError(null);
    try {
      await librarianService.claimHandover(item.requestId, { copyBarcode: copyCode.trim() });
      toast.success("Handover confirmed. The loan has started.");
      setConfirmClaim(false);
      onClose();
      await onCompleted();
    } catch (e) {
      if (toApiError(e).code === "BARCODE_MISMATCH") {
        const message = "The code you entered is not the assigned copy. Check the book in your hand and try again.";
        setError(message);
        throw new Error(message);
      }
      setError(describeError(e));
      setCheck(null);
      throw e;
    } finally {
      setBusy(null);
    }
  };

  const handleClose = () => {
    if (isPending) return;
    onClose();
  };

  const footer = item ? (
    <>
      <Button
        variant="danger-outline"
        onClick={() => setDialog("reject")}
        disabled={isPending}
      >
        Reject Handover
      </Button>
      <Button
        onClick={() => setConfirmClaim(true)}
        disabled={!canConfirm || isPending}
        loading={busy === "claim"}
      >
        Confirm Handover
      </Button>
    </>
  ) : (
    <Button variant="ghost" onClick={handleClose} disabled={isPending}>
      Close
    </Button>
  );

  return (
    <>
      <Modal
        title="Handover"
        subtitle={request ? `${request.bookTitle} · ${request.student.firstName} ${request.student.lastName}` : undefined}
        size="lg"
        className="handover-modal"
        closeBlocked={isPending}
        onClose={handleClose}
        footer={footer}
      >
        {details.loading && !data ? (
          <LoadingState rows={4} />
        ) : details.error || !request ? (
          <ErrorState
            message={details.error ?? "Request not found."}
            onRetry={() => void details.reload()}
          />
        ) : (
          <div className="handover-modal-grid">
            {/* Left: compact summary */}
            <aside className="handover-modal-summary" aria-label="Request summary">
              <div className="handover-modal-summary__top">
                <BookCover
                  src={coverUrl}
                  title={request.bookTitle}
                  className="handover-modal-summary__cover"
                />
                <div className="handover-modal-summary__meta">
                  <StatusBadge status={request.status} />
                  <strong className="handover-modal-summary__title">{request.bookTitle}</strong>
                  <span className="subtle handover-modal-summary__student">
                    {request.student.firstName} {request.student.lastName}
                  </span>
                  <span className="subtle handover-modal-summary__number">
                    {request.student.studentNumber}
                  </span>
                </div>
              </div>
              <div className="handover-modal-tracker">
                <BookStepTracker
                  ariaLabel="Request lifecycle"
                  steps={([
                    {
                      key: "requested",
                      label: "Requested",
                      sublabel: formatDate(request.requestedAt),
                      icon: Check,
                      state: "done",
                    },
                    {
                      key: "ready",
                      label: request.status === "EXPIRED" ? "Expired" : request.status === "CANCELLED" ? "Cancelled" : "Ready",
                      sublabel: request.approvedAt ? formatDate(request.approvedAt) : null,
                      icon: request.status === "EXPIRED" || request.status === "CANCELLED" || request.status === "RELEASE_REJECTED"
                        ? AlertTriangle
                        : request.status === "CLAIMED"
                          ? Check
                          : PackageCheck,
                      state: request.status === "APPROVED"
                        ? "current"
                        : request.status === "CLAIMED"
                          ? "done"
                          : request.status === "PENDING"
                            ? "pending"
                            : "error",
                    },
                    {
                      key: "borrowed",
                      label: "Borrowed",
                      sublabel: request.claimedAt ? formatDate(request.claimedAt) : null,
                      icon: request.status === "CLAIMED" ? Check : BookOpen,
                      state: request.status === "CLAIMED" ? "done" : "pending",
                    },
                  ] as TrackerStep[])}
                />
              </div>
              <dl className="kv handover-modal-summary__kv">
                <div>
                  <dt>{assignedBarcodes.length > 1 ? "Assigned copies" : "Assigned copy"}</dt>
                  <dd>{assignedBarcodes.length > 0 ? assignedBarcodes.join(", ") : (request.copy?.barcode ?? "Not assigned")}</dd>
                </div>
                {quantity > 1 && (
                  <div><dt>Quantity</dt><dd>{quantity} copies</dd></div>
                )}
                <div><dt>Loan duration</dt><dd>{request.requestedDurationDays ? `${request.requestedDurationDays} days` : "—"}</dd></div>
                <div><dt>Requested</dt><dd>{formatDate(request.requestedAt)}</dd></div>
                <div><dt>Pickup deadline</dt><dd>{request.pickupDeadline ? formatDate(request.pickupDeadline) : "—"}</dd></div>
                {request.decisionReason && (
                  <div className="handover-modal-summary__note"><dt>Note</dt><dd>{request.decisionReason}</dd></div>
                )}
              </dl>
            </aside>

            {/* Right: 3 steps in order */}
            <div className="handover-modal-steps">
              {item ? (
                <>
                  <ol className="handover-stepper" aria-label="Handover steps">
                    {checkSteps.map((step, index) => (
                      <li
                        key={step.label}
                        className={`handover-stepper__item is-${step.state}`}
                        aria-current={step.state === "current" ? "step" : undefined}
                      >
                        <span className="handover-stepper__number">
                          {step.state === "done" ? <Check size={13} strokeWidth={2.75} aria-hidden="true" /> : index + 1}
                        </span>
                        <span>{step.label}</span>
                      </li>
                    ))}
                  </ol>

                  <section className={`handover-step${check ? (eligible ? " is-done" : " is-blocked") : " is-current"}`}>
                    <div className="handover-step__head">
                      <span className="handover-step__title">1. Eligibility check</span>
                      <Button
                        variant={check ? "secondary" : "primary"}
                        size="sm"
                        onClick={runCheck}
                        loading={busy === "check"}
                        disabled={busy !== null}
                      >
                        Review / Check
                      </Button>
                    </div>
                    {check && <PenaltySummary check={check} />}
                  </section>

                  <section className={`handover-step${!eligible ? " is-locked" : idOk && copyOk ? " is-done" : " is-current"}`}>
                    <div className="handover-step__head">
                      <span className="handover-step__title">2. Verify student &amp; copy</span>
                    </div>
                    <p className="subtle handover-id-reminder">
                      Check the student&apos;s school ID against their name and number before releasing.
                    </p>
                    <div className="handover-check-row">
                      <CheckboxField
                        label="I checked the student's school ID against the name and student number on this request."
                        checked={idOk}
                        onChange={(e) => setIdOk(e.target.checked)}
                      />
                    </div>
                    <div className="handover-check-row">
                      <CopyCodeField
                        expected={item.copy.barcode}
                        value={copyCode}
                        onChange={setCopyCode}
                        missingMessage="This copy has no code, so the handover can't be confirmed here. Contact an admin."
                      />
                    </div>
                  </section>

                  <section className={`handover-step${!canConfirm ? " is-locked" : " is-current"}`}>
                    <div className="handover-step__head">
                      <span className="handover-step__title">3. Complete handover</span>
                    </div>
                    {error && <Alert kind="error">{error}</Alert>}
                    <p className="subtle handover-actions__helper">
                      {canConfirm
                        ? "All checks complete. Click Confirm Handover below to release the copy and start the loan."
                        : "Confirm Handover unlocks after Review / Check finds the student eligible, ID is verified, and the copy code matches."}
                    </p>
                  </section>
                </>
              ) : (
                <Alert kind="info">
                  This request is {statusLabel(request.status).toLowerCase()} and is no longer awaiting release.
                </Alert>
              )}
            </div>
          </div>
        )}
      </Modal>

      {confirmClaim && item && (
        <ConfirmDialog
          title={`Confirm handover to ${item.student.firstName} ${item.student.lastName}?`}
          message={`This releases copy ${item.copy.barcode} and starts the loan for ${item.student.firstName} ${item.student.lastName}.`}
          details={[
            { label: "Book", value: item.book.title },
            { label: "Student", value: `${item.student.firstName} ${item.student.lastName}` },
            { label: "Copy", value: item.copy.barcode },
          ]}
          variant="positive"
          confirmLabel="Confirm handover"
          onClose={() => setConfirmClaim(false)}
          onConfirm={confirm}
        />
      )}

      {dialog === "reject" && item && (
        <ActionReasonDialog
          title={`Reject handover for ${item.student.firstName} ${item.student.lastName}?`}
          intro="The assigned copy will be released and the student will need to request again."
          details={[
            { label: "Book", value: item.book.title },
            { label: "Student", value: `${item.student.firstName} ${item.student.lastName}` },
            { label: "Copy", value: item.copy.barcode },
          ]}
          reasons={REJECT_REASONS}
          confirmLabel="Reject handover"
          danger
          notesRequired={false}
          onClose={() => setDialog(null)}
          onSubmit={async (reasonCode, notes) => {
            setBusy("reject");
            try {
              await librarianService.rejectHandover(item.requestId, { reasonCode, notes });
              toast.success("Handover rejected.");
              setDialog(null);
              onClose();
              await onCompleted();
            } finally {
              setBusy(null);
            }
          }}
        />
      )}
    </>
  );
}
