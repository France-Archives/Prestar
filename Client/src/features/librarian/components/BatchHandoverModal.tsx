import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { CheckboxField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { BookToRelease, PenaltyCheck } from "@/types";
import { describeError } from "@/utils/errors";
import CopyCodeField, { copyCodeMatches } from "./CopyCodeField";
import PenaltySummary from "./PenaltySummary";

interface Props {
  /** The ticked rows: all belong to one student. */
  rows: BookToRelease[];
  onClose: () => void;
  onCompleted: () => void | Promise<void>;
}

const MISMATCH = "The code you entered is not the assigned copy.";

// One penalty check and one ID check for the student; every book still needs its own copy code scanned.
// Books release independently: a failing one is reported and stays waiting.
export default function BatchHandoverModal({ rows: ticked, onClose, onCompleted }: Props) {
  const [rows] = useState(ticked); // keep the books on screen after the list reloads without the released ones
  const toast = useToast();
  const student = rows[0]?.student;
  const [check, setCheck] = useState<PenaltyCheck | null>(null);
  const [idOk, setIdOk] = useState(false);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"check" | "release" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [results, setResults] = useState<librarianService.BatchHandoverResult[] | null>(null);

  const eligible = Boolean(check?.eligible);
  // A request for several copies is released whole; the server accepts the code of any copy reserved under it.
  const barcodesOf = (r: BookToRelease) => (r.copies?.length ? r.copies.map((c) => c.barcode) : [r.copy.barcode]);
  const codeOk = (r: BookToRelease) => barcodesOf(r).some((bc) => copyCodeMatches(codes[r.requestId] ?? "", bc));
  const allMatch = rows.every(codeOk);
  const canRelease = eligible && idOk && allMatch;
  const title = (id: string) => rows.find((r) => r.requestId === id)?.book.title ?? `Request ${id}`;

  const runCheck = async () => {
    setBusy("check");
    setError(null);
    try {
      setCheck(await librarianService.checkHandoverEligibility(rows[0].requestId));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  };

  const release = async () => {
    setBusy("release");
    setError(null);
    try {
      const res = await librarianService.batchHandover(rows.map((r) => ({ requestId: r.requestId, copyBarcode: codes[r.requestId] ?? "" })));
      setConfirm(false);
      await onCompleted(); // reload the waiting list either way
      if (res.failed === 0) {
        toast.success(`${res.released} ${res.released === 1 ? "book" : "books"} released. The loans have started.`);
        onClose();
      } else {
        setResults(res.results);
      }
    } catch (e) {
      setError(describeError(e));
      setCheck(null); // eligibility may have changed: check again
      throw e;
    } finally {
      setBusy(null);
    }
  };

  const pending = busy !== null;
  return (
    <>
      <Modal
        title={`Release ${rows.length} ${rows.length === 1 ? "book" : "books"}`}
        subtitle={student ? `${student.firstName} ${student.lastName} · ${student.studentNumber}` : undefined}
        size="lg"
        className="handover-modal"
        closeBlocked={pending}
        onClose={() => { if (!pending) onClose(); }}
        footer={results ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button onClick={() => setConfirm(true)} disabled={!canRelease || pending}>
              Release {rows.length} {rows.length === 1 ? "book" : "books"}
            </Button>
          </>
        )}
      >
        {results ? (
          <ul className="batch-results" aria-label="Release results">
            {results.map((r) => (
              <li key={r.requestId}>
                {r.ok
                  ? <Alert kind="ok"><strong>{title(r.requestId)}</strong>: released. The loan has started.</Alert>
                  : <Alert kind="error"><strong>{title(r.requestId)}</strong>: {r.code === "BARCODE_MISMATCH" ? MISMATCH : r.message ?? "Could not release this book."} It stays waiting.</Alert>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="handover-modal-steps">
            <section className={`handover-step${check ? (eligible ? " is-done" : " is-blocked") : " is-current"}`}>
              <div className="handover-step__head">
                <span className="handover-step__title">1. Check penalties</span>
                <Button variant={check ? "secondary" : "primary"} size="sm" onClick={runCheck} loading={busy === "check"} disabled={pending}>
                  Check penalties
                </Button>
              </div>
              {check && <PenaltySummary check={check} />}
            </section>

            <section className={`handover-step${!eligible ? " is-locked" : canRelease ? " is-done" : " is-current"}`}>
              <div className="handover-step__head">
                <span className="handover-step__title">2. Verify student &amp; copies</span>
              </div>
              <div className="handover-check-row">
                <CheckboxField
                  label="I checked the student's school ID against the name and student number on these requests."
                  checked={idOk}
                  onChange={(e) => setIdOk(e.target.checked)}
                />
              </div>
              <div className="batch-copy-list">
                {rows.map((r) => (
                  <div key={r.requestId} className="handover-check-row">
                    <p className="batch-copy-list__title">{r.book.title}{(r.quantity ?? 1) > 1 && ` · ${r.quantity} copies, released together`}</p>
                    <CopyCodeField
                      expected={barcodesOf(r).find((bc) => copyCodeMatches(codes[r.requestId] ?? "", bc)) ?? r.copy.barcode}
                      value={codes[r.requestId] ?? ""}
                      onChange={(v) => setCodes((prev) => ({ ...prev, [r.requestId]: v }))}
                      missingMessage="This copy has no code, so it can't be released here. Contact an admin."
                    />
                    {codeOk(r) && <span className="subtle">Copy matched.</span>}
                  </div>
                ))}
              </div>
            </section>
            {error && <Alert kind="error">{error}</Alert>}
          </div>
        )}
      </Modal>
      {confirm && (
        <ConfirmDialog
          title={`Release ${rows.length} ${rows.length === 1 ? "book" : "books"} to ${student?.firstName} ${student?.lastName}?`}
          message="Each book is released on its own. A book that fails stays waiting."
          details={rows.map((r) => ({ label: r.book.title, value: r.copy.barcode }))}
          variant="positive"
          confirmLabel={`Release ${rows.length} ${rows.length === 1 ? "book" : "books"}`}
          onClose={() => setConfirm(false)}
          onConfirm={release}
        />
      )}
    </>
  );
}
