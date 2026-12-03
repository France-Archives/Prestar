import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { RoleRef } from "@/types";
import { describeError } from "@/utils/errors";
import RoleChecklist from "./RoleChecklist";

interface Props {
  user: { id: string; name: string; roles: RoleRef[] };
  onClose: () => void;
  onDone: () => void;
}

// The server keeps at least one role per user and refuses to remove the last administrator.
export default function UserRolesDialog({ user, onClose, onDone }: Props) {
  const toast = useToast();
  const roles = useAsync(() => adminService.listRoles(), []);
  const [selected, setSelected] = useState(user.roles.map((r) => r.code));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (selected.length === 0) return setError("Choose at least one role.");
    setBusy(true);
    setError(null);
    try {
      await adminService.setUserRoles(user.id, selected);
      toast.success("Roles updated.");
      onDone();
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Roles: ${user.name}`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} loading={busy} disabled={busy || !roles.data}>Save roles</Button>
        </>
      }
    >
      <p className="subtle">The user can do everything any of their roles allows. Changes apply on their next request.</p>
      {roles.loading && !roles.data ? (
        <LoadingState rows={3} />
      ) : roles.error ? (
        <Alert kind="error">{roles.error}</Alert>
      ) : (
        <RoleChecklist roles={roles.data ?? []} selected={selected} onChange={setSelected} disabled={busy} />
      )}
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
  );
}
