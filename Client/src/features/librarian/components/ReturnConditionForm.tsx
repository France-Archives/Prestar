import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { SelectField, TextareaField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { COPY_CONDITIONS, FINE_TYPES, type CopyCondition, type FineType, type ReturnResult, type StaffLoan } from "@/types";
import { statusLabel } from "@/utils/constants";
import { describeError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";
import * as librarianService from "@/services/librarianService";
import CopyCodeField, { copyCodeMatches } from "./CopyCodeField";

interface ReturnConditionFormProps {
  loan: StaffLoan;
  onClose: () => void;
  onDone: (result: ReturnResult) => void;
}

type DamageType = Extract<FineType, "DAMAGE_MINOR" | "DAMAGE_MAJOR">;

// Returns are never blocked by overdue, fines or suspension. There is no daily overdue fine.
export default function ReturnConditionForm({ loan, onClose, onDone }: ReturnConditionFormProps) {
  const [condition, setCondition] = useState<CopyCondition>("GOOD");
  const [notes, setNotes] = useState("");
  const [damageType, setDamageType] = useState<DamageType | "">("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyCode, setCopyCode] = useState("");
  // The librarian types or scans the code on the book in hand, so a wrong copy can't be returned on this loan.
  const copyMatches = copyCodeMatches(copyCode, loan.copyBarcode);
  const damageTypes = FINE_TYPES.filter((type): type is DamageType => type !== "LOST_BOOK");
  // shortcut: no damage photo is kept (the server has no evidence storage); add one if the library needs proof.
  const damaged = condition === "DAMAGED" || condition === "UNUSABLE";
  const canSubmit = !busy && copyMatches && (!damaged || damageType !== "");

  const submit = async () => {
    if (!canSubmit) throw new Error("This return cannot be submitted.");
    setBusy(true);
    setError(null);
    try {
      const result = await librarianService.returnLoan(loan.id, {
        condition,
        notes: notes.trim() || undefined,
        fineType: damaged && damageType ? damageType : undefined,
      });
      onDone(result);
      onClose();
    } catch (e) {
      setError(describeError(e));
      throw e;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <Modal
      title="Confirm return"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button className="return-confirm-action" onClick={() => setConfirming(true)} disabled={!canSubmit}>
            Confirm return
          </Button>
        </>
      }
    >
      <div>
        <strong>{loan.bookTitle}</strong>
        <p className="subtle">
          Copy {loan.copyBarcode} · {loan.student.firstName} {loan.student.lastName} ({loan.student.studentNumber}) · due {formatDate(loan.dueAt)}
        </p>
      </div>
      <CopyCodeField
        expected={loan.copyBarcode}
        value={copyCode}
        onChange={setCopyCode}
        missingMessage="This loan has no copy code; it can't be returned here. Contact an admin."
      />
      <SelectField label="Condition of the returned copy" value={condition} onChange={(e) => setCondition(e.target.value as CopyCondition)}>
        {COPY_CONDITIONS.map((c) => (
          <option key={c} value={c}>
            {statusLabel(c)}
          </option>
        ))}
      </SelectField>
      {damaged && (
        <>
          <SelectField label="Damage type" value={damageType} onChange={(event) => setDamageType(event.target.value as DamageType)} required>
            <option value="">Choose damage type…</option>
            {damageTypes.map((type) => <option key={type} value={type}>{statusLabel(type)}</option>)}
          </SelectField>
          {!damageType && <p className="subtle">Choose a damage type before confirming.</p>}
        </>
      )}
      <TextareaField label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <p className="subtle">
        {condition === "GOOD" || condition === "NEW" || condition === "FAIR"
          ? "A usable copy goes back to the shelf, or is offered to the first eligible student in the reservation queue."
          : "The copy goes to maintenance and the student gets the damage fine for the type you chose."}
      </p>
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
      {confirming && (
        <ConfirmDialog
          title={`Confirm return of ${loan.bookTitle}?`}
          message={`This closes ${loan.student.firstName} ${loan.student.lastName}'s loan and updates the copy based on its recorded condition.`}
          details={[
            { label: "Book", value: loan.bookTitle },
            { label: "Student", value: `${loan.student.firstName} ${loan.student.lastName}` },
            { label: "Copy", value: loan.copyBarcode },
            { label: "Condition", value: statusLabel(condition) },
          ]}
          variant="positive"
          confirmLabel="Confirm return"
          loading={busy}
          onClose={() => setConfirming(false)}
          onConfirm={submit}
        />
      )}
    </>
  );
}