import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { InputField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import Money from "@/components/data-display/Money";
import { useToast } from "@/hooks/useToast";
import * as finesService from "@/services/finesService";
import type { PaymentMethod, StaffFine } from "@/types";
import { statusLabel } from "@/utils/constants";
import { ApiError, describeError, toApiError } from "@/utils/errors";

interface PaymentFormProps {
  fine: StaffFine;
  onClose: () => void;
  onDone: () => void;
}

// Payments are made IN PERSON. This form only RECORDS a payment received at the desk; nothing here moves money.
export default function PaymentForm({ fine, onClose, onDone }: PaymentFormProps) {
  const toast = useToast();
  const [amount] = useState(String(fine.amount));
  const [method] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | undefined>();
  const [receiptError, setReceiptError] = useState<string | undefined>();

  const submit = async () => {
    const n = Number(amount);
    if (!(n > 0)) return setError("Enter an amount greater than 0.");
    if (!reference.trim()) return setError("Official receipt number is required.");
    setConfirming(true);
  };

  const recordPayment = async () => {
    const n = Number(amount);
    if (!(n > 0) || busy || !reference.trim()) throw new Error("Enter a valid payment amount and receipt number.");
    setBusy(true);
    setError(null);
    setAmountError(undefined);
    setReceiptError(undefined);
    try {
      await finesService.recordPayment(fine.id, {
        amount: n,
        paymentMethod: method,
        referenceNumber: reference.trim() || null,
        receiptNo: reference.trim(),
        remarks: remarks.trim() || null,
      });
      toast.success("Payment recorded.");
      onDone();
      onClose();
    } catch (e) {
      const apiError = toApiError(e);
      if (apiError.code === "INVALID_STATE") {
        setError("This fine has already been settled. The list has been refreshed.");
        onDone();
        throw new ApiError("INVALID_STATE", "This fine has already been settled. The list has been refreshed.", 409);
      } else if (apiError.status === 409) {
        setReceiptError("This official receipt number has already been used.");
      } else if (apiError.status === 400 || apiError.message.toLowerCase().includes("partial")) {
        setAmountError(apiError.message || "Only the full fine amount is accepted.");
      } else {
        setError(describeError(e));
      }
      throw e;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <Modal
      title="Record payment"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !reference.trim()}>
            Record payment
          </Button>
        </>
      }
    >
      <div className="card-subtle">
        <strong>
          {fine.student.firstName} {fine.student.lastName}
        </strong>
        <p className="subtle">
          {fine.fineTypeLabel ?? statusLabel(fine.fineType)} · {fine.bookTitle}
        </p>
      </div>
      <Alert kind="info">Cash only, full payment. Record only money already received at the library counter.</Alert>
      <InputField label="Amount (₱)" type="number" min={0} step="0.01" value={amount} readOnly error={amountError} />
      <InputField label="Official receipt no." value={reference} onChange={(e) => { setReference(e.target.value); setReceiptError(undefined); }} required error={receiptError} />
      <InputField label="Remarks (optional)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
      {confirming && (
        <ConfirmDialog
          title={`Record a payment of ₱${Number(amount).toFixed(2)}?`}
          message={`This records ₱${Number(amount).toFixed(2)} received from ${fine.student.firstName} ${fine.student.lastName}.`}
          details={[
            { label: "Student", value: `${fine.student.firstName} ${fine.student.lastName}` },
            { label: "Book", value: fine.bookTitle },
            { label: "Payment", value: <Money value={Number(amount)} /> },
          ]}
          confirmLabel="Record payment"
          loading={busy}
          onClose={() => setConfirming(false)}
          onConfirm={recordPayment}
        />
      )}
    </>
  );
}