import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import { TextareaField } from "@/components/forms/FormField";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import * as authService from "@/services/authService";
import type { MyLibrarianApplication } from "@/types";
import { describeError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";

export default function ApplyLibrarianPage() {
  const latest = useAsync(() => authService.getMyLibrarianApplication(), []);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<MyLibrarianApplication | null>(null);
  const [again, setAgain] = useState(false);

  const app = sent ?? latest.data ?? null;
  const showForm = !app || (app.status === "Rejected" && again);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      setSent(await authService.applyForLibrarian(note.trim() || undefined));
      setAgain(false);
      setNote("");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHero title="Apply as librarian" description="Ask an admin for librarian access on your account. You keep your student account and borrowing." compact />
      {latest.loading && !latest.data && !sent ? (
        <LoadingState rows={2} />
      ) : latest.error && !sent ? (
        <ErrorState message={latest.error} onRetry={() => void latest.reload()} />
      ) : (
        <div className="card">
          {app?.status === "Pending" && (
            <Alert kind="info">Waiting for an admin. Sent {formatDate(app.submittedAt)}. We will notify you when it is decided.</Alert>
          )}
          {app?.status === "Approved" && (
            <Alert kind="ok">You have librarian access. Use Switch role in your profile menu to open the librarian view.</Alert>
          )}
          {app?.status === "Rejected" && (
            <Alert kind="error">Your last application was not approved. Reason: {app.reviewReason}</Alert>
          )}
          {app?.status === "Rejected" && !again && (
            <Button onClick={() => setAgain(true)}>Apply again</Button>
          )}
          {showForm && (
            <>
              <TextareaField
                label="Note (optional)"
                maxLength={500}
                hint="Tell the admin why you are applying. Up to 500 characters."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              {error && <Alert kind="error">{error}</Alert>}
              <Button onClick={() => void submit()} loading={busy} disabled={busy}>Send application</Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
