import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import Card from "@/components/ui/Card";
import ErrorState from "@/components/feedback/ErrorState";
import FileUpload from "@/components/forms/FileUpload";
import LoadingState from "@/components/feedback/LoadingState";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as verificationService from "@/services/verificationService";
import { ApiError, describeError } from "@/utils/errors";
import { validateCorFile } from "@/utils/validators";
import CorCameraCapture from "../components/CorCameraCapture";

type Source = "camera" | "file";

export default function UploadCORPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const terms = useAsync(() => verificationService.listAcademicTerms(), []);
  const verifications = useAsync(() => verificationService.listMyVerifications(), []);
  const [source, setSource] = useState<Source>("camera");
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

  const switchSource = (next: Source) => {
    setSource(next);
    setFile(null);
    setFileError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!file) return setFileError(source === "camera" ? "Take a photo first." : "Choose a file.");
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
    <div className="page" style={{ maxWidth: 760 }}>
      <PageHero eyebrow="Account" title="Submit COR" description="Take a realtime photo of your Certificate of Registration using your camera. Only genuine captured images (JPG, PNG, WebP) are accepted for verification." leading={<BackButton fallback={ROUTES.student.cor} />} compact />
      <Card>
        <form className="stack" onSubmit={submit} noValidate>
          <Alert kind="info">Your captured COR photo will be securely uploaded and stored in private storage for library staff review.</Alert>
          <Alert kind="info">A photo is a submission. Library staff still review every COR, and you can borrow books once approved.</Alert>
          {uploadLocked ? (
            <Alert kind="info">Your COR for this term is already approved. You can submit a new one next term.</Alert>
          ) : activeTermVerification?.status === "PENDING" ? (
            <Alert kind="info">Your COR for this term is waiting for review. Submitting a new photo replaces it.</Alert>
          ) : activeTerm ? (
            <Alert kind="info">Your submission is assigned to the current academic term. Current term: {activeTerm.name}.</Alert>
          ) : (
            <Alert kind="warn">There is no active academic term, so a COR cannot be submitted right now.</Alert>
          )}

          {formError && <Alert kind="error">{formError}</Alert>}

          {!uploadLocked && activeTerm && (
            <>
              <Tabs<Source> tabs={[{ key: "camera", label: "Camera Photo" }, { key: "file", label: "Upload Image" }]} active={source} onChange={switchSource} />

              {source === "camera" ? (
                <>
                  <CorCameraCapture
                    disabled={busy}
                    onCapture={(f) => {
                      setFile(f);
                      setFileError(null);
                    }}
                  />
                  {fileError && <Alert kind="error">{fileError}</Alert>}
                </>
              ) : (
                <FileUpload label="COR image" file={file} onChange={(f) => { setFile(f); setFileError(null); }} error={fileError} hint="Only genuine captured images (JPG, PNG, WebP) up to 10MB are accepted. PDFs are not allowed." />
              )}

              <div className="row-actions">
                <Button type="submit" disabled={busy || !chosen}>Submit COR</Button>
                <Button variant="ghost" onClick={() => navigate(ROUTES.student.cor)} disabled={busy}>Cancel</Button>
              </div>
            </>
          )}
        </form>
      </Card>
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