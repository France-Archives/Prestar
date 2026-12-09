import { Clock, Info } from "lucide-react";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import * as adminService from "@/services/adminService";
import BorrowingPolicyForm from "../components/BorrowingPolicyForm";

// GET /admin/settings and PATCH /admin/settings/:key (system_settings table; SETTINGS_MANAGE permission).
export default function SystemSettingsPage() {
  const list = useAsync(() => adminService.listSettings(), []);

  return (
    <div className="page settings-page">
      <PageHero
        title="System settings"
        description="Configure borrowing limits, pickup windows, and fine amounts. Every change is audited."
        compact
      />

      <div className="settings-meta-notes">
        <p className="staff-info-note">
          <Info size={14} aria-hidden="true" />
          <span>The backend enforces every limit. Changes take effect immediately and are audited.</span>
        </p>
        <p className="staff-info-note">
          <Clock size={14} aria-hidden="true" />
          <span>Times shown in Asia/Manila</span>
        </p>
      </div>

      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <BorrowingPolicyForm settings={list.data ?? []} onSaved={() => void list.reload()} />
      )}
    </div>
  );
}
