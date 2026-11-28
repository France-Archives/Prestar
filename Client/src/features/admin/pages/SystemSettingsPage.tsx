import Alert from "@/components/feedback/Alert";
import Card from "@/components/ui/Card";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as adminService from "@/services/adminService";
import BorrowingPolicyForm from "../components/BorrowingPolicyForm";

// D7 GET /admin/settings (read-only: limits are defined in Server/config/libraryRules.js)
// D8 PATCH /admin/settings/:key — BLOCKED: no system_settings table exists. Settings are read-only here.
export default function SystemSettingsPage() {
  const list = useAsync(() => adminService.listSettings(), []);

  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <PageHero eyebrow="System" title="System settings" description="Configured values. Every change is audited." leading={<BackButton fallback={ROUTES.admin.dashboard} />} />
      <div className="stack">
        <Card title="Environment">
          <dl className="kv">
            <div><dt>Data source</dt><dd>Backend API</dd></div>
            <div><dt>API base URL</dt><dd>{import.meta.env.VITE_API_BASE_URL ?? "/api/v1"}</dd></div>
            <div><dt>Display time zone</dt><dd>Asia/Manila</dd></div>
            <div><dt>Timestamps</dt><dd>UTC ISO 8601</dd></div>
          </dl>
        </Card>
        <Alert kind="info">
          Policy limits are configured in server environment rules. Dynamic policy modification requires database persistence (no <code>system_settings</code> table exists yet). Settings shown below are read-only.
        </Alert>
        {list.loading && !list.data ? <LoadingState rows={2} /> : list.error ? <ErrorState message={list.error} onRetry={() => void list.reload()} /> : (
          <BorrowingPolicyForm settings={list.data ?? []} onSaved={() => void list.reload()} />
        )}
      </div>
    </div>
  );
}