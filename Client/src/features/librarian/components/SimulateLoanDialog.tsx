import { useState } from "react";
import Button from "@/components/common/Button";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { SimulateScenario } from "@/services/librarianService";
import type { StaffLoan } from "@/types";
import { describeError } from "@/utils/errors";

const CHOICES: { scenario: SimulateScenario; label: string }[] = [
  { scenario: "DUE_TOMORROW", label: "Due tomorrow" },
  { scenario: "OVERDUE_1", label: "Overdue (1 day)" },
  { scenario: "OVERDUE_4", label: "Overdue more than 3 days" },
  { scenario: "RESET", label: "Back to normal" },
];

// Admin demo tool: moves one loan's due date so overdue and due-soon can be shown without waiting.
export default function SimulateLoanDialog({ loan, onClose, onDone }: { loan: StaffLoan; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (scenario: SimulateScenario, label: string) => {
    setBusy(true);
    setError(null);
    try {
      await librarianService.simulateLoan(loan.id, scenario);
      toast.success(`${loan.bookTitle}: ${label}.`);
      onDone();
      onClose();
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  return (
    <Modal title="Simulate" subtitle={`${loan.bookTitle} · ${loan.copyBarcode}`} size="sm" closeBlocked={busy} onClose={() => { if (!busy) onClose(); }}>
      <p className="subtle">Demo only. Changes this loan&apos;s due date; Back to normal restores the real one.</p>
      <div className="table-actions" style={{ flexDirection: "column", alignItems: "stretch" }}>
        {CHOICES.map((c) => (
          <Button key={c.scenario} variant="secondary" disabled={busy} onClick={() => void choose(c.scenario, c.label)}>{c.label}</Button>
        ))}
      </div>
      {error && <p className="setting-row__error" role="alert">{error}</p>}
    </Modal>
  );
}
