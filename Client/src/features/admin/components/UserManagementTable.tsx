import { Link } from "react-router-dom";
import Button from "@/components/common/Button";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import { ROUTES } from "@/app/routeConfig";
import { normalizeUserRole } from "@/utils/permissions";
import type { AccountStatus, AdminUserListRow, AdminUserRow, Suspension } from "@/types";
import { formatDate } from "@/utils/formatDate";
import { suspensionLabel } from "./SuspensionDialogs";

interface Props {
  rows: AdminUserListRow[];
  currentUserId: string | undefined;
  onChangeStatus: (u: AdminUserRow) => void;
  /** Shown when the viewer may assign roles (USER_MANAGE). */
  onEditRoles?: (u: AdminUserListRow & { id: string }) => void;
  /** Active suspensions by user id; students get Suspend / Lift actions when the handlers are given. */
  suspensions?: Map<string, Suspension>;
  onSuspend?: (u: AdminUserRow) => void;
  onLift?: (u: AdminUserRow, s: Suspension) => void;
}

const LIVE_STATUS: Record<string, AccountStatus> = { Active: "ACTIVE", Suspended: "SUSPENDED", Inactive: "DISABLED" };

/** The status dialog only reads id, displayName and accountStatus. */
function asAccountRow(u: AdminUserListRow): AdminUserRow | null {
  if ("displayName" in u) return u;
  if (!u.id) return null;
  return { id: u.id, displayName: u.name, accountStatus: LIVE_STATUS[u.status] ?? "ACTIVE" } as AdminUserRow;
}

// The service handles paging for this view; the table only renders the current page.
export default function UserManagementTable({ rows, currentUserId, onChangeStatus, onEditRoles, suspensions, onSuspend, onLift }: Props) {
  const suspensionOf = (u: AdminUserListRow) => (u.id ? suspensions?.get(u.id) : undefined);
  const columns: Column<AdminUserListRow>[] = [
    { key: "name", header: "Name", render: (u) => <b>{"displayName" in u ? u.displayName : u.name}</b> },
    { key: "email", header: "Email", render: (u) => u.email ?? "—" },
    { key: "role", header: "Account", render: (u) => <StatusBadge status={u.role} /> },
    {
      key: "roles",
      header: "Roles",
      render: (u) => ("roles" in u && u.roles?.length ? u.roles.map((r) => r.name).join(", ") : "—"),
    },
    {
      key: "status",
      header: "Status",
      render: (u) => {
        const suspension = suspensionOf(u);
        return (
          <>
            <StatusBadge status={"accountStatus" in u ? u.accountStatus : u.status} />
            {suspension && <div className="subtle" title={suspension.reason}>{suspensionLabel(suspension)}</div>}
          </>
        );
      },
    },
    { key: "createdAt", header: "Created", render: (u) => ("createdAt" in u ? formatDate(u.createdAt) : "—") },
    {
      key: "actions",
      header: "",
      render: (u) => {
        const account = asAccountRow(u);
        if (!account) return null;
        const isStudent = normalizeUserRole(u.role) === "STUDENT"; // the live list may send "Student"
        const studentId = ("studentId" in u && u.studentId) ? u.studentId : (isStudent ? account.id : null);
        return (
          <div className="row-actions">
            {studentId && (
              <Link
                to={ROUTES.admin.studentDetails(studentId)}
                className="btn btn-ghost btn-sm"
                style={{ textDecoration: "none", minHeight: 44 }}
              >
                View details
              </Link>
            )}
            {onEditRoles && (
              <Button variant="ghost" size="sm" onClick={() => onEditRoles({ ...u, id: account.id })}>
                Edit roles
              </Button>
            )}
            {u.role === "STUDENT" && (() => {
              const suspension = suspensionOf(u);
              if (suspension && onLift) {
                return <Button variant="ghost" size="sm" onClick={() => onLift(account, suspension)}>Lift suspension</Button>;
              }
              return !suspension && onSuspend ? <Button variant="ghost" size="sm" onClick={() => onSuspend(account)}>Suspend</Button> : null;
            })()}
            <Button variant="ghost" size="sm" disabled={account.id === currentUserId} onClick={() => onChangeStatus(account)}>
              Change status
            </Button>
          </div>
        );
      },
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(u) => ("id" in u && u.id ? u.id : `${u.role}-${"name" in u ? u.name : u.displayName}`)}
      empty="No users match."
      pageSize={100}
    />
  );
}
