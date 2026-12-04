import Alert from "@/components/feedback/Alert";
import Card from "@/components/ui/Card";
import type { Setting } from "@/types";
import { ALLOWED_DURATIONS, statusLabel } from "@/utils/constants";
import SystemSettingsForm from "./SystemSettingsForm";

// Policy limits and fine amounts (lost-book default, minor/major damage) are editable settings.
// Allowed durations are fixed by the agreements/database CHECK constraints, so they are read-only here.
export default function BorrowingPolicyForm({ settings, onSaved }: { settings: Setting[]; onSaved: () => void }) {
  return (
    <div className="stack">
      <Alert kind="info">The backend enforces every limit. This screen only edits the configured values.</Alert>
      <SystemSettingsForm settings={settings} onSaved={onSaved} empty="No policy settings are configured." />
      <Card title="Fixed by the agreements" note="Not editable in the UI.">
        <dl className="kv">
          <div><dt>Allowed durations</dt><dd>{ALLOWED_DURATIONS.join(", ")} days</dd></div>
          <div><dt>{statusLabel("LOST_BOOK")}</dt><dd>The book&apos;s price, or the default lost-book fine above</dd></div>
          <div><dt>Daily overdue fine</dt><dd>None</dd></div>
        </dl>
      </Card>
    </div>
  );
}