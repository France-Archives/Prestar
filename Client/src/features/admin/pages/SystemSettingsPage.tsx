import Card from "@/components/ui/Card";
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
    <div className="page" style={{ maxWidth: 900 }}>
      <PageHero eyebrow="System" title="System settings" description="Configured values. Every change is audited." compact />
      <div className="stack">
        <Card title="Environment">
          <dl className="kv">
            <div><dt>Data source</dt><dd>Backend API</dd></div>
            <div><dt>API base URL</dt><dd>{import.meta.env.VITE_API_BASE_URL ?? "/api"}</dd></div>
            <div><dt>Display time zone</dt><dd>Asia/Manila</dd></div>
            <div><dt>Timestamps</dt><dd>UTC ISO 8601</dd></div>
          </dl>
        </Card>
        {list.loading && !list.data ? <LoadingState rows={2} /> : list.error ? <ErrorState message={list.error} onRetry={() => void list.reload()} /> : (
          <BorrowingPolicyForm settings={list.data ?? []} onSaved={() => void list.reload()} />
        )}
      </div>
    </div>
  );
}