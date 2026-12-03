import { CheckboxField } from "@/components/forms/FormField";
import type { AdminRole } from "@/types";

interface Props {
  roles: AdminRole[];
  selected: string[];
  onChange: (codes: string[]) => void;
  disabled?: boolean;
}

/** Checkbox list of RBAC roles; a user's permissions are the union of the checked roles. */
export default function RoleChecklist({ roles, selected, onChange, disabled }: Props) {
  return (
    <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 4 }}>
      <legend className="subtle">Roles</legend>
      {roles.map((role) => (
        <CheckboxField
          key={role.code}
          disabled={disabled}
          checked={selected.includes(role.code)}
          onChange={(e) => onChange(e.target.checked ? [...selected, role.code] : selected.filter((c) => c !== role.code))}
          label={
            <>
              <b>{role.name}</b>
              {role.description && <span className="subtle"> · {role.description}</span>}
            </>
          }
        />
      ))}
    </fieldset>
  );
}
