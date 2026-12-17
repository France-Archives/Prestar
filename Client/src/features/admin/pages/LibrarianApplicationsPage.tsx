import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import Pagination from "@/components/data-display/Pagination";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import { SelectField, TextareaField } from "@/components/forms/FormField";
import PageHero from "@/components/layout/PageHero";
import Modal from "@/components/ui/Modal";
import Tabs from "@/components/ui/Tabs";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { ApplicationReviewResult, ApplicationRoleCode, ApplicationStatus, LibrarianApplication } from "@/types";
import { describeError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";

const TABS: { key: ApplicationStatus; label: string }[] = [
  { key: "Pending", label: "Pending" },
  { key: "Approved", label: "Approved" },
  { key: "Rejected", label: "Rejected" },
];
const ROLE_LABELS: Record<ApplicationRoleCode, string> = {
  LIBRARIAN_CIRCULATION: "Librarian – Circulation (desk work)",
  LIBRARIAN_FULL: "Librarian – Everything",
};

type Review = { kind: "approve" | "reject"; app: LibrarianApplication };

function ReviewDialog({ review, onClose, onDone }: { review: Review; onClose: () => void; onDone: (r: ApplicationReviewResult) => void }) {
  const { kind, app } = review;
  const [role, setRole] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = kind === "approve" ? role !== "" : reason.trim() !== "";

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(kind === "approve"
        ? await adminService.approveLibrarianApplication(app.id, role as ApplicationRoleCode)
        : await adminService.rejectLibrarianApplication(app.id, reason.trim()));
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${kind === "approve" ? "Approve" : "Reject"}: ${app.firstName} ${app.lastName}`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void save()} loading={busy} disabled={busy || !ready}>{kind === "approve" ? "Approve" : "Reject"}</Button>
        </>
      }
    >
      {kind === "approve" ? (
        <SelectField label="Role" required value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Choose a role</option>
          {Object.entries(ROLE_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </SelectField>
      ) : (
        <TextareaField
          label="Reason"
          required
          maxLength={500}
          hint="The applicant will see this in the email."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      )}
      {error && <Alert kind="error">{error}</Alert>}
    </Modal>
  );
}

export default function LibrarianApplicationsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<ApplicationStatus>("Pending");
  const [page, setPage] = useState(1);
  const [review, setReview] = useState<Review | null>(null);
  const list = useAsync(() => adminService.listLibrarianApplications(tab, page), [tab, page]);
  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;

  const done = ({ application, emailSent }: ApplicationReviewResult) => {
    const approved = application.status === "Approved";
    const text = approved ? `Approved — ${application.email} now has librarian access.` : "Application rejected.";
    if (emailSent) toast.success(text);
    else toast.info(`${text.replace(/\.$/, "")}, but the email could not be sent.`);
    setReview(null);
    void list.reload();
  };

  const columns: Column<LibrarianApplication>[] = [
    { key: "name", header: "Name", render: (a) => `${a.firstName} ${a.lastName}` },
    { key: "email", header: "Email" },
    { key: "studentNumber", header: "Student no." },
    { key: "note", header: "Note", render: (a) => a.note ?? "-" },
    { key: "submittedAt", header: "Submitted", render: (a) => formatDate(a.submittedAt) },
    ...(tab === "Pending"
      ? [{
          key: "actions", header: "",
          render: (a: LibrarianApplication) => (
            <div className="row-actions">
              <Button size="sm" onClick={() => setReview({ kind: "approve", app: a })}>Approve</Button>
              <Button size="sm" variant="ghost" onClick={() => setReview({ kind: "reject", app: a })}>Reject</Button>
            </div>
          ),
        }]
      : [
          { key: "reviewedAt", header: "Reviewed", render: (a: LibrarianApplication) => `${formatDate(a.reviewedAt)}${a.reviewedBy ? ` by ${a.reviewedBy.name}` : ""}` },
          tab === "Approved"
            ? { key: "roleCode", header: "Role", render: (a: LibrarianApplication) => ROLE_LABELS[a.roleCode as ApplicationRoleCode] ?? a.roleCode }
            : { key: "reason", header: "Reason" },
        ]),
  ];

  return (
    <div className="page">
      <PageHero title="Librarian applications" description="Students who asked for librarian access. Approving adds the role to their account." compact />
      <Tabs<ApplicationStatus> tabs={TABS} active={tab} onChange={(t) => { setTab(t); setPage(1); }} ariaLabel="Application status" />
      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card">
          <DataTable columns={columns} rows={list.data?.data ?? []} rowKey={(a) => a.id} empty={`No ${tab.toLowerCase()} applications.`} pageSize={100} />
          {meta && totalPages > 1 && (
            <Pagination
              page={meta.page}
              totalPages={totalPages}
              from={(meta.page - 1) * meta.pageSize + 1}
              to={Math.min(meta.total, meta.page * meta.pageSize)}
              total={meta.total}
              onPrev={() => setPage(Math.max(1, page - 1))}
              onNext={() => setPage(Math.min(totalPages, page + 1))}
              onPageChange={setPage}
            />
          )}
        </div>
      )}
      {review && <ReviewDialog review={review} onClose={() => setReview(null)} onDone={done} />}
    </div>
  );
}
