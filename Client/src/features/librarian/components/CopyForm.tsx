import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { InputField, SelectField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/hooks/useToast";
import * as booksService from "@/services/booksService";
import type { BookCopy, BookCopyStatus, CopyRecordCondition, UUID } from "@/types";
import { statusLabel } from "@/utils/constants";
import { describeError } from "@/utils/errors";

type CopyFormProps = { onClose: () => void; onDone: () => void; bookTitle?: string } & ({ bookId: UUID; copy?: undefined } | { copy: BookCopy; bookId?: undefined });

// ON_LOAN and RESERVED change only through handover, returns, cancellation and expiry; WITHDRAWN is permanent.
const EDITABLE: BookCopyStatus[] = ["AVAILABLE", "MAINTENANCE", "WITHDRAWN"];
const LOCKED: BookCopyStatus[] = ["ON_LOAN", "RESERVED", "WITHDRAWN"];
const MAX_COPIES = 50;
const CONDITIONS: CopyRecordCondition[] = ["GOOD", "DAMAGED"];

export default function CopyForm({ bookId, copy, bookTitle, onClose, onDone }: CopyFormProps) {
  const toast = useToast();
  const locked = copy ? LOCKED.includes(copy.status) : false;
  const [status, setStatus] = useState<BookCopyStatus>(copy?.status ?? "AVAILABLE");
  const [condition, setCondition] = useState<CopyRecordCondition>(copy?.condition === "DAMAGED" ? "DAMAGED" : "GOOD");
  const [count, setCount] = useState("1");
  const [busy, setBusy] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const persist = async (confirmed = false) => {
    setBusy(true);
    setError(null);
    try {
      if (copy) {
        await booksService.updateCopy(copy.id, {
          ...(status !== copy.status ? { status } : {}),
          ...(condition !== copy.condition ? { condition } : {}),
        });
        toast.success("Copy updated.");
      } else {
        const total = Number(count);
        if (!Number.isInteger(total) || total < 1 || total > MAX_COPIES) {
          setError(`Enter a whole number of copies from 1 to ${MAX_COPIES}.`);
          return;
        }
        await booksService.createCopy(bookId, { count: total, condition });
        toast.success(total === 1 ? "Copy added." : `${total} copies added.`);
      }
      onDone();
      onClose();
    } catch (e) {
      setError(describeError(e));
      if (confirmed) throw e;
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (copy && !locked && status !== copy.status && status === "WITHDRAWN") {
      setConfirmStatus(true);
      return;
    }
    void persist();
  };

  return (
    <>
    <Modal
      title={copy ? `Edit copy ${copy.barcode}` : "Add copies"}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={busy || locked}>
            Save copy
          </Button>
        </>
      }
    >
      {!copy && <p className="subtle">Each copy gets a unique accession number when it is saved.</p>}
      {!copy && <InputField label="Number of copies" type="number" min={1} max={MAX_COPIES} value={count} onChange={(e) => setCount(e.target.value)} />}
      {copy && (
        <SelectField
          label="Status"
          value={status}
          disabled={locked}
          hint={copy.status === "WITHDRAWN" ? "Withdrawn copies are permanent; their history is kept." : locked ? "A copy that is on loan or reserved changes only through returns, handover or cancellation." : undefined}
          onChange={(e) => setStatus(e.target.value as BookCopyStatus)}
        >
          {!EDITABLE.includes(copy.status) && <option value={copy.status}>{statusLabel(copy.status)}</option>}
          {EDITABLE.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </SelectField>
      )}
      <SelectField label="Condition" value={condition} disabled={locked} onChange={(e) => setCondition(e.target.value as CopyRecordCondition)}>
        {CONDITIONS.map((c) => (
          <option key={c} value={c}>
            {statusLabel(c)}
          </option>
        ))}
      </SelectField>
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
      {confirmStatus && copy && (
        <ConfirmDialog
          title={`Change copy ${copy.barcode} to ${statusLabel(status)}?`}
          message={`Withdrawing a copy of ${bookTitle ?? "this book"} is permanent. Its loan history is kept.`}
          details={[
            { label: "Copy", value: copy.barcode },
            { label: "Book", value: bookTitle ?? "—" },
            { label: "New status", value: statusLabel(status) },
          ]}
          variant="destructive"
          confirmLabel={`Set ${statusLabel(status)}`}
          loading={busy}
          onClose={() => setConfirmStatus(false)}
          onConfirm={() => persist(true)}
        />
      )}
    </>
  );
}