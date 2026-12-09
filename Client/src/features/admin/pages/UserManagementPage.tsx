import { useState } from "react";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import CustomSelect from "@/components/forms/CustomSelect";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import * as adminService from "@/services/adminService";
import type { AccountStatus, AdminUserListRow, AdminUserRow, Suspension, UserRole } from "@/types";
import { can } from "@/utils/permissions";
import { statusLabel } from "@/utils/constants";
import AccountStatusDialog from "../components/AccountStatusDialog";
import { LiftSuspensionDialog, SuspendDialog } from "../components/SuspensionDialogs";
import UserManagementTable from "../components/UserManagementTable";
import UserRolesDialog from "../components/UserRolesDialog";

const PAGE_SIZE = 10;
const ROLES: UserRole[] = ["STUDENT", "LIBRARIAN", "ADMIN"];
const STATUSES: AccountStatus[] = ["ACTIVE", "SUSPENDED", "PENDING_VERIFICATION", "DISABLED"];

export default function UserManagementPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<"" | UserRole>("");
  const [status, setStatus] = useState<"" | AccountStatus>("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<AdminUserRow | null>(null);
  const [rolesTarget, setRolesTarget] = useState<(AdminUserListRow & { id: string }) | null>(null);
  const list = useAsync(
    () => adminService.listUsers({ search: search || undefined, role: role || undefined, accountStatus: status || undefined, page, pageSize: PAGE_SIZE }),
    [search, role, status, page],
  );
  const active = useAsync(() => adminService.listSuspensions(), []);
  const suspensions = new Map((active.data ?? []).map((s) => [s.userId, s]));
  const [suspendTarget, setSuspendTarget] = useState<AdminUserRow | null>(null);
  const [liftTarget, setLiftTarget] = useState<{ user: AdminUserRow; suspension: Suspension } | null>(null);
  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;

  return (
    <div className="page">
      <PageHero
        title="Users"
        description="Students, Librarians and Admins. Suspending a student blocks borrowing, reserving and renewing but never changes existing loans or due dates."
        compact
      />
      <div className="toolbar" style={{ marginTop: 0 }}>
        <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search name, email or number…" />
        <CustomSelect style={{ width: "auto", minWidth: 150 }} ariaLabel="Role" value={role} onChange={(next) => { setRole(next as "" | UserRole); setPage(1); }}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{statusLabel(r)}</option>)}
        </CustomSelect>
        <CustomSelect style={{ width: "auto", minWidth: 160 }} ariaLabel="Account status" value={status} onChange={(next) => { setStatus(next as "" | AccountStatus); setPage(1); }}>
          <option value="">All statuses</option>
          {STATUSES.filter((s) => s !== "PENDING_VERIFICATION").map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </CustomSelect>
      </div>
      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card">
          <UserManagementTable
            rows={list.data?.data ?? []}
            currentUserId={user?.id}
            onChangeStatus={setTarget}
            onEditRoles={can(user, "MANAGE_LIBRARIANS") ? setRolesTarget : undefined}
            suspensions={suspensions}
            onSuspend={active.data ? setSuspendTarget : undefined}
            onLift={(u, s) => setLiftTarget({ user: u, suspension: s })}
          />
          {meta && (
            <Pagination
              page={meta.page}
              totalPages={totalPages}
              from={meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1}
              to={Math.min(meta.total, meta.page * meta.pageSize)}
              total={meta.total}
              onPrev={() => setPage(Math.max(1, page - 1))}
              onNext={() => setPage(Math.min(totalPages, page + 1))}
              onPageChange={setPage}
            />
          )}
        </div>
      )}
      {rolesTarget && (
        <UserRolesDialog
          user={{
            id: rolesTarget.id,
            name: "displayName" in rolesTarget ? rolesTarget.displayName : rolesTarget.name,
            roles: "roles" in rolesTarget ? rolesTarget.roles ?? [] : [],
          }}
          onClose={() => setRolesTarget(null)}
          onDone={() => void list.reload()}
        />
      )}
      {suspendTarget && (
        <SuspendDialog name={suspendTarget.displayName} userId={suspendTarget.id} onClose={() => setSuspendTarget(null)} onDone={() => void active.reload()} />
      )}
      {liftTarget && (
        <LiftSuspensionDialog
          name={liftTarget.user.displayName}
          suspension={liftTarget.suspension}
          onClose={() => setLiftTarget(null)}
          onDone={() => void active.reload()}
        />
      )}
      {target && <AccountStatusDialog user={target} onClose={() => setTarget(null)} onDone={() => void list.reload()} />}
    </div>
  );
}