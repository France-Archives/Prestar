import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import { CheckboxField, InputField, TextareaField } from "@/components/forms/FormField";
import PageHero from "@/components/layout/PageHero";
import Modal from "@/components/ui/Modal";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { AdminRole, Permission, PermissionInfo } from "@/types";
import { describeError } from "@/utils/errors";

// Roles and their permissions live in the database (roles, role_permissions). System roles are fixed.
export default function RolesPage() {
  const toast = useToast();
  const roles = useAsync(() => adminService.listRoles(), []);
  const permissions = useAsync(() => adminService.listPermissions(), []);
  const [editing, setEditing] = useState<AdminRole | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminRole | null>(null);

  const label = (code: Permission) => permissions.data?.find((p) => p.code === code)?.description ?? code;

  const remove = async () => {
    if (!deleting) return;
    try {
      await adminService.deleteRole(deleting.id);
      toast.success(`${deleting.name} deleted.`);
      void roles.reload();
    } catch (e) {
      toast.error(describeError(e));
      throw e;
    }
  };

  const columns: Column<AdminRole>[] = [
    {
      key: "name",
      header: "Role",
      mobilePrimary: true,
      render: (r) => (
        <div>
          <b>{r.name}</b>
          {r.isSystem && <span className="subtle"> · system</span>}
          {r.description && <p className="subtle">{r.description}</p>}
        </div>
      ),
    },
    {
      key: "permissions",
      header: "Can",
      render: (r) => (r.permissions.length ? r.permissions.map(label).join(" · ") : "Nothing yet"),
    },
    { key: "userCount", header: "Users", render: (r) => String(r.userCount) },
    {
      key: "actions",
      header: "",
      render: (r) => r.isSystem ? null : (
        <div className="row-actions">
          <Button variant="ghost" size="sm" onClick={() => setEditing(r)}>Edit</Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={r.userCount > 0}
            title={r.userCount > 0 ? "Remove this role from its users first." : undefined}
            onClick={() => setDeleting(r)}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHero
        eyebrow="People"
        title="Roles"
        description="What each role may do. A user can hold several roles and gets everything they allow."
        compact
        actions={<Button onClick={() => setEditing("new")} disabled={!permissions.data}>New role</Button>}
      />
      {roles.loading && !roles.data ? (
        <LoadingState rows={4} />
      ) : roles.error ? (
        <ErrorState message={roles.error} onRetry={() => void roles.reload()} />
      ) : (
        <div className="card">
          <DataTable columns={columns} rows={roles.data ?? []} rowKey={(r) => r.id} empty="No roles yet." />
        </div>
      )}
      {editing && permissions.data && (
        <RoleFormDialog
          role={editing === "new" ? null : editing}
          permissions={permissions.data}
          onClose={() => setEditing(null)}
          onSaved={() => void roles.reload()}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          message="The role is removed for good. Nobody holds it, so no one loses access."
          variant="destructive"
          confirmLabel="Delete role"
          onClose={() => setDeleting(null)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}

function RoleFormDialog({ role, permissions, onClose, onSaved }: {
  role: AdminRole | null;
  permissions: PermissionInfo[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [selected, setSelected] = useState<Permission[]>(role?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) return setError("A name is required.");
    setBusy(true);
    setError(null);
    const req = { name: name.trim(), description: description.trim() || null, permissions: selected };
    try {
      if (role) await adminService.updateRole(role.id, req);
      else await adminService.createRole(req);
      toast.success(role ? "Role updated." : "Role created.");
      onSaved();
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={role ? `Edit ${role.name}` : "New role"}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} loading={busy} disabled={busy}>{role ? "Save role" : "Create role"}</Button>
        </>
      }
    >
      <InputField label="Name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      <TextareaField label="Description" maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} />
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 4 }}>
        <legend className="subtle">Permissions</legend>
        {permissions.map((p) => (
          <CheckboxField
            key={p.code}
            disabled={busy}
            checked={selected.includes(p.code)}
            onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, p.code] : cur.filter((c) => c !== p.code)))}
            label={p.description}
          />
        ))}
      </fieldset>
      {role && role.userCount > 0 && (
        <Alert kind="info">{role.userCount} user{role.userCount === 1 ? "" : "s"} hold this role; changes apply on their next request.</Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
  );
}
