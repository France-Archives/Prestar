import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { SelectField, TextareaField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { AccountStatus, AdminUserRow } from "@/types";
import { statusLabel } from "@/utils/constants";
import { describeError } from "@/utils/errors";

// Library suspensions are managed separately (Suspend / Lift); this dialog only deactivates or reactivates.
const OPTIONS: AccountStatus[] = ["ACTIVE", "DISABLED"];
const label = (s: AccountStatus) => (s === "DISABLED" ? "Inactive" : statusLabel(s));

interface Props {
  user: AdminUserRow;
  onClose: () => void;
  onDone: () => void;
}

// A reason is required and audited. Suspension never changes existing loans or due dates.
// Reversing DISABLED is TO CONFIRM; the mock allows it.
export default function AccountStatusDialog({ user, onClose, onDone }: Props) {
  const toast = useToast();
  const [status, setStatus] = useState<AccountStatus>(user.accountStatus === "ACTIVE" ? "DISABLED" : "ACTIVE");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!reason.trim()) return setError("A reason is required.");
    setConfirming(true);
  };

  const updateStatus = async () => {
    if (!reason.trim() || busy) throw new Error("A reason is required.");
    setBusy(true);
    setError(null);
    try {
      await adminService.updateUserStatus(user.id, { status, reason: reason.trim() });
      toast.success("Account status updated.");
      onDone();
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
      title={`Change status: ${user.displayName}`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={status === "ACTIVE" ? "primary" : "danger"} onClick={() => void submit()} disabled={busy}>Update status</Button>
        </>
      }
    >
      <p className="subtle">Current status: {label(user.accountStatus)}. An inactive student cannot borrow, reserve or renew. To restrict a student temporarily, use Suspend instead.</p>
      <SelectField label="New status" value={status} onChange={(e) => setStatus(e.target.value as AccountStatus)}>
        {OPTIONS.map((s) => (
          <option key={s} value={s}>{label(s)}</option>
        ))}
      </SelectField>
      <TextareaField label="Reason (kept in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} required />
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
      {confirming && (
        <ConfirmDialog
          title={`${status === "ACTIVE" ? "Reactivate" : "Deactivate"} ${user.displayName}'s account?`}
          message={`${user.displayName}'s status will change to ${label(status)}; new borrowing, reservations, and renewals are affected.`}
          details={[
            { label: "User", value: user.displayName },
            { label: "New status", value: label(status) },
          ]}
          variant={status === "ACTIVE" ? "positive" : "destructive"}
          confirmLabel={status === "ACTIVE" ? "Reactivate account" : "Deactivate account"}
          loading={busy}
          onClose={() => setConfirming(false)}
          onConfirm={updateStatus}
        />
      )}
    </>
  );
}