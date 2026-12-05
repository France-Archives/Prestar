import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import Card from "@/components/ui/Card";
import { CheckboxField } from "@/components/forms/FormField";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { BookToRelease, PenaltyCheck } from "@/types";
import { describeError, toApiError } from "@/utils/errors";
import CopyCodeField, { copyCodeMatches } from "./CopyCodeField";
import ActionReasonDialog, { REJECT_REASONS } from "./ActionReasonDialog";
import PenaltySummary from "./PenaltySummary";

interface HandoverChecklistProps {
  item: BookToRelease;
  onChanged: () => void;
}

// Check Penalties -> Confirm Handover. The backend re-checks eligibility inside the handover transaction,
// and mandatory restrictions cannot be bypassed here. Reject Handover releases the copy.
export default function HandoverChecklist({ item, onChanged }: HandoverChecklistProps) {
  const toast = useToast();
  const [check, setCheck] = useState<PenaltyCheck | null>(null);
  const [idOk, setIdOk] = useState(false);
  const [copyCode, setCopyCode] = useState("");
  const [busy, setBusy] = useState<"check" | "claim" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"reject" | null>(null);
  const [confirmClaim, setConfirmClaim] = useState(false);

  const runCheck = async () => {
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
    setBusy("claim");
    setError(null);
    try {
      await librarianService.claimHandover(item.requestId, { copyBarcode: copyCode.trim() });
      toast.success("Handover confirmed. The loan has started.");
      onChanged();
    } catch (e) {
      if (toApiError(e).code === "BARCODE_MISMATCH") {
        const message = "The code you entered is not the assigned copy. Check the book in your hand and try again.";
        setError(message);
        throw new Error(message); // the confirm dialog shows what is thrown; the checks above are still valid
      }
      setError(describeError(e));
      setCheck(null); // eligibility may have changed: check again
      throw e;
    } finally {
      setBusy(null);
    }
  };

  const copyOk = copyCodeMatches(copyCode, item.copy.barcode);
  const canConfirm = Boolean(check?.eligible) && idOk && copyOk;
  const checkSteps = [
    { label: "Check penalties", state: !check ? "current" : check.eligible ? "done" : "blocked" },
    { label: "Verify student and copy", state: !check ? "pending" : !check.eligible ? "blocked" : idOk && copyOk ? "done" : "current" },
    { label: "Confirm handover", state: !check ? "pending" : !check.eligible ? "blocked" : canConfirm ? "current" : "pending" },
  ] as const;

  return (
    <Card title="Handover checklist" className="handover-checklist-card">
      <div className="stack">
        <div>
          <Button variant={check ? "secondary" : "primary"} onClick={runCheck} loading={busy === "check"}>
            Review / Check
          </Button>
        </div>
        {check && <PenaltySummary check={check} />}

        <ol className="handover-stepper" aria-label="Handover steps">
          {checkSteps.map((step, index) => (
            <li key={step.label} className={`handover-stepper__item is-${step.state}`} aria-current={step.state === "current" ? "step" : undefined}>
              <span className="handover-stepper__number">{index + 1}</span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>

        <hr style={{ border: 0, borderTop: "1px solid var(--color-line)" }} />

        <div className="handover-check-row">
          <CheckboxField label="I checked the student's school ID against the name and student number on this request." checked={idOk} onChange={(e) => setIdOk(e.target.checked)} />
        </div>
        <div className="handover-check-row">
          <CopyCodeField
            expected={item.copy.barcode}
            value={copyCode}
            onChange={setCopyCode}
            missingMessage="This copy has no code, so the handover can't be confirmed here. Contact an admin."
          />
        </div>

        {error && <Alert kind="error">{error}</Alert>}

        <div className="row-actions handover-actions">
          <Button onClick={() => setConfirmClaim(true)} disabled={!canConfirm || busy !== null}>
            Confirm Handover
          </Button>
          <Button variant="danger-outline" onClick={() => setDialog("reject")}>
            Reject Handover
          </Button>
        </div>
        <p className="subtle handover-actions__helper">Confirm Handover unlocks after Review / Check finds the student eligible.</p>
      </div>

      {confirmClaim && (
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
      {dialog === "reject" && (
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
            await librarianService.rejectHandover(item.requestId, { reasonCode, notes });
            toast.success("Handover rejected.");
            onChanged();
          }}
        />
      )}
    </Card>
  );
}