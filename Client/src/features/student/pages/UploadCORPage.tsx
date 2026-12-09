import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Calendar, Lock, ShieldCheck } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as verificationService from "@/services/verificationService";
import { ApiError, describeError } from "@/utils/errors";
import { validateCorFile } from "@/utils/validators";
import CorCameraCapture from "../components/CorCameraCapture";

export default function UploadCORPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const terms = useAsync(() => verificationService.listAcademicTerms(), []);
  const verifications = useAsync(() => verificationService.listMyVerifications(), []);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (terms.loading || verifications.loading) return <div className="page"><LoadingState rows={3} /></div>;
  if (terms.error) return <div className="page"><ErrorState message={terms.error} onRetry={() => void terms.reload()} /></div>;
  if (verifications.error) return <div className="page"><ErrorState message={verifications.error} onRetry={() => void verifications.reload()} /></div>;

  const options = (terms.data ?? []).filter((t) => t.status === "ACTIVE");
  const activeTerm = options.find((term) => term.status === "ACTIVE");
  const chosen = activeTerm?.id || "";
  const activeTermVerification = activeTerm
    ? (verifications.data ?? []).find((verification) => verification.academicTermId === activeTerm.id)
    : undefined;
  // The server refuses a new upload only once this term's COR is approved; a Pending or Rejected one can be replaced.
  const uploadLocked = activeTermVerification?.status === "APPROVED";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!file) return setFileError("Take a photo first.");
    const problem = validateCorFile(file);
    setFileError(problem);
    if (problem) return;
    setConfirming(true);
  };

  const submitCor = async () => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const submitted = await verificationService.submitCor({ academicTermId: chosen, file });
      toast.success(`COR submitted${submitted.termName ? ` for ${submitted.termName}` : ""}. It is waiting for review.`);
      navigate(ROUTES.student.cor);
    } catch (err) {
      setFormError(describeError(err));
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
        await verifications.reload();
      }
      throw err;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page cor-upload-page">
      <PageHero
        title="Submit COR"
        description="Take a clear photo of your Certificate of Registration."
        leading={<BackButton fallback={ROUTES.student.cor} />}
        compact
      />

      <div className="cor-upload-shell">
        <div className="cor-upload-meta" role="list" aria-label="COR submission details">
          <span className="cor-upload-meta__item" role="listitem">
            <Calendar size={14} aria-hidden="true" />
            <span>{activeTerm ? activeTerm.name : "No active academic term"}</span>
          </span>
          <span className="cor-upload-meta__item" role="listitem">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Staff review before borrowing</span>
          </span>
          <span className="cor-upload-meta__item" role="listitem">
            <Lock size={14} aria-hidden="true" />
            <span>Stored privately</span>
          </span>
        </div>

        {uploadLocked ? (
          <Alert kind="info">Your COR for this term is already approved. You can submit a new one next term.</Alert>
        ) : !activeTerm ? (
          <Alert kind="warn">There is no active academic term, so a COR cannot be submitted right now.</Alert>
        ) : (
          <form className="cor-upload-form" onSubmit={submit} noValidate>
            {activeTermVerification?.status === "PENDING" && (
              <Alert kind="info">Your COR for this term is waiting for review. Submitting a new photo replaces it.</Alert>
            )}
            {formError && <Alert kind="error">{formError}</Alert>}
            {fileError && <Alert kind="error">{fileError}</Alert>}

            <CorCameraCapture
              disabled={busy}
              allowUploadFallback={false}
              onCapture={(f) => {
                setFile(f);
                setFileError(null);
              }}
              cancelAction={
                <Link to={ROUTES.student.cor} className="link-btn cor-upload-cancel">
                  Cancel
                </Link>
              }
              submitAction={
                <Button type="submit" disabled={busy || !chosen || !file} loading={busy}>
                  {busy ? "Submitting…" : "Submit COR"}
                </Button>
              }
            />
          </form>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          title="Submit this COR?"
          message="This photo will be submitted for staff review and used to verify your registration."
          details={[{ label: "Academic term", value: activeTerm?.name ?? "Current academic term" }]}
          confirmLabel="Submit COR"
          onClose={() => setConfirming(false)}
          onConfirm={submitCor}
        />
      )}
    </div>
  );
}