import { useState, type FormEvent } from "react";
import { Check, Circle, Eye, EyeOff } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import Modal from "@/components/ui/Modal";

interface ChangePasswordModalProps {
  onClose: () => void;
  /** Optional handler when a backend change-password endpoint is added later. */
  onSubmitPassword?: (input: { currentPassword: string; newPassword: string }) => Promise<void>;
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Shared Change password modal.
 * Password rules mirror Server/validators/authValidator.js (`passwordPolicyError`):
 * - at least 8 characters
 * - at most 72 UTF-8 bytes
 * - at least one letter and one number
 */
export default function ChangePasswordModal({ onClose, onSubmitPassword }: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const backendSupported = Boolean(onSubmitPassword);

  const rules = [
    { id: "min8", label: "At least 8 characters", met: newPassword.length >= 8 },
    { id: "max72", label: "At most 72 bytes", met: newPassword.length > 0 && utf8ByteLength(newPassword) <= 72 },
    { id: "alnum", label: "At least one letter and one number", met: /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword) },
    { id: "match", label: "Matches confirmation", met: newPassword.length > 0 && newPassword === confirmPassword },
  ];

  const isValid = Boolean(currentPassword.length > 0 && rules.every((r) => r.met));

  const handleClose = () => {
    if (busy) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    onClose();
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!backendSupported || !isValid || busy) return;
    setError(null);
    setConfirmOpen(true);
  };

  const performChange = async () => {
    if (!onSubmitPassword) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmitPassword({ currentPassword, newPassword });
      handleClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update password.");
      throw cause;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        title="Change password"
        size="form"
        onClose={handleClose}
        closeBlocked={busy}
        className="profile-modal"
        footer={
          <div className="profile-modal-foot">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="change-password-form"
              variant="primary"
              loading={busy}
              disabled={!backendSupported || !isValid || busy}
            >
              {busy ? "Updating..." : "Update password"}
            </Button>
          </div>
        }
      >
        <form id="change-password-form" className="settings-pw-form" onSubmit={handleFormSubmit} noValidate>
          {!backendSupported && (
            <Alert kind="info">Password change isn&apos;t available yet.</Alert>
          )}
          {error && <Alert kind="error">{error}</Alert>}

          <label className="field">
            <span className="label">Current password</span>
            <div className="settings-pw-input-wrap">
              <input
                className="input"
                type={showCurrent ? "text" : "password"}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="settings-pw-toggle"
                aria-label={showCurrent ? "Hide current password" : "Show current password"}
                onClick={() => setShowCurrent((v) => !v)}
              >
                {showCurrent ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
          </label>

          <label className="field">
            <span className="label">New password</span>
            <div className="settings-pw-input-wrap">
              <input
                className="input"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="settings-pw-toggle"
                aria-label={showNew ? "Hide new password" : "Show new password"}
                onClick={() => setShowNew((v) => !v)}
              >
                {showNew ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
          </label>

          <label className="field">
            <span className="label">Confirm new password</span>
            <div className="settings-pw-input-wrap">
              <input
                className="input"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="settings-pw-toggle"
                aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                onClick={() => setShowConfirm((v) => !v)}
              >
                {showConfirm ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
          </label>

          <ul className="settings-pw-rules" aria-label="Password requirements">
            {rules.map((rule) => (
              <li key={rule.id} className={rule.met ? "is-met" : ""}>
                {rule.met ? <Check size={14} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                <span>{rule.label}</span>
              </li>
            ))}
          </ul>
        </form>
      </Modal>

      {confirmOpen && (
        <ConfirmDialog
          title="Change your password?"
          message="Your account password will be updated immediately."
          confirmLabel="Change password"
          variant="positive"
          onClose={() => setConfirmOpen(false)}
          onConfirm={performChange}
        />
      )}
    </>
  );
}
