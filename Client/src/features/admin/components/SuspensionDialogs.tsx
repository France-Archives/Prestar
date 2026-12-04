import { useState } from "react";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { InputField } from "@/components/forms/FormField";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { Suspension } from "@/types";
import { formatDate } from "@/utils/formatDate";

interface DialogProps {
  name: string;
  onClose: () => void;
  onDone: () => void;
}

/** "Suspended until 12 Dec 2026" / "Suspended until lifted". */
export function suspensionLabel(s: Suspension): string {
  return s.endDate ? `Suspended until ${formatDate(s.endDate)}` : "Suspended until lifted";
}

// Reason is required (the student sees it). With no end date the suspension lasts until an admin lifts it.
export function SuspendDialog({ name, userId, onClose, onDone }: DialogProps & { userId: string }) {
  const toast = useToast();
  const [endDate, setEndDate] = useState("");
  return (
    <ConfirmDialog
      title={`Suspend ${name}?`}
      message="The student cannot borrow, reserve or renew while suspended. Existing loans and due dates are not changed. The student is notified."
      variant="destructive"
      confirmLabel="Suspend"
      reasonLabel="Reason (shown to the student)"
      onClose={onClose}
      onConfirm={async (reason) => {
        await adminService.suspendStudent(userId, { reason, endDate: endDate || undefined });
        toast.success(`${name} is suspended.`);
        onDone();
      }}
    >
      <InputField
        label="End date (optional)"
        hint="Last day of the suspension. Leave empty to keep it until you lift it."
        type="date"
        value={endDate}
        onChange={(e) => setEndDate(e.target.value)}
      />
    </ConfirmDialog>
  );
}

export function LiftSuspensionDialog({ name, suspension, onClose, onDone }: DialogProps & { suspension: Suspension }) {
  const toast = useToast();
  return (
    <ConfirmDialog
      title={`Lift ${name}'s suspension?`}
      message="The student can borrow, reserve and renew again if no other restriction applies. The student is notified."
      details={[
        { label: "Reason", value: suspension.reason },
        { label: "Status", value: suspensionLabel(suspension) },
      ]}
      variant="positive"
      confirmLabel="Lift suspension"
      onClose={onClose}
      onConfirm={async () => {
        await adminService.liftSuspension(suspension.id);
        toast.success(`${name}'s suspension was lifted.`);
        onDone();
      }}
    />
  );
}
