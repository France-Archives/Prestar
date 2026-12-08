import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, LockKeyhole } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import StatusBadge from "@/components/data-display/StatusBadge";
import Button from "@/components/common/Button";
import Modal from "@/components/ui/Modal";
import { MOCK_COLLEGES } from "@/constants/academicPrograms";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import * as authService from "@/services/authService";
import type { SessionUser, UpdateProfileRequest } from "@/types";
import { describeError } from "@/utils/errors";

interface EditProfileModalProps {
  user: SessionUser;
  onClose: () => void;
  onSaved?: () => void;
}

const YEAR_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const NAME_PART_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ\s'.-]+$/;

function LockedField({ label, value }: { label: string; value: string }) {
  return (
    <div className="field profile-display-field">
      <span className="label">{label}</span>
      <div className="profile-readonly-value">
        <span>{value || "—"}</span>
        <LockKeyhole size={15} aria-hidden="true" />
      </div>
    </div>
  );
}

/** Shared Edit profile modal for Student, Librarian, and Admin accounts. */
export default function EditProfileModal({ user, onClose, onSaved }: EditProfileModalProps) {
  const { refresh } = useAuth();
  const toast = useToast();
  const student = user.student;
  const isEmailVerified = Boolean(user.emailVerified || user.emailVerifiedAt);

  const initialCollege = useMemo(() => {
    if (!student) return "";
    return (
      student.college ??
      MOCK_COLLEGES.find((c) => c.courses.some((course) => course.name === student.program))?.name ??
      ""
    );
  }, [student]);

  const [middleName, setMiddleName] = useState(student?.middleName ?? "");
  const [suffix, setSuffix] = useState(student?.suffix ?? "");
  const [college, setCollege] = useState(initialCollege);
  const [program, setProgram] = useState(student?.program ?? "");
  const [yearLevel, setYearLevel] = useState(student?.yearLevel ? String(student.yearLevel) : "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Sync if user prop changes while open and untouched
  useEffect(() => {
    setMiddleName(student?.middleName ?? "");
    setSuffix(student?.suffix ?? "");
    setCollege(initialCollege);
    setProgram(student?.program ?? "");
    setYearLevel(student?.yearLevel ? String(student.yearLevel) : "");
  }, [student, initialCollege]);

  const collegeObj = useMemo(
    () => MOCK_COLLEGES.find((c) => c.name === college) ?? null,
    [college],
  );
  const programOptions = useMemo(() => {
    const names = collegeObj ? collegeObj.courses.map((c) => c.name) : [];
    if (program && !names.includes(program)) return [program, ...names];
    return names;
  }, [collegeObj, program]);

  const isDirty = Boolean(
    student && (
      middleName.trim() !== (student.middleName ?? "").trim()
      || suffix.trim() !== (student.suffix ?? "").trim()
      || college.trim() !== initialCollege.trim()
      || program.trim() !== (student.program ?? "").trim()
      || yearLevel !== (student.yearLevel ? String(student.yearLevel) : "")
    ),
  );

  const requestClose = () => {
    if (saving) return;
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  const validate = (): boolean => {
    if (!student) return false;
    const errors: Record<string, string> = {};
    if (middleName.trim() && (!NAME_PART_RE.test(middleName.trim()) || middleName.trim().length > 100)) {
      errors.middleName = "Letters, spaces, apostrophes, periods, and dashes only (max 100 characters).";
    }
    if (suffix.trim() && (!NAME_PART_RE.test(suffix.trim()) || suffix.trim().length > 100)) {
      errors.suffix = "Letters, spaces, apostrophes, periods, and dashes only (max 100 characters).";
    }
    if (!college.trim()) {
      errors.college = "College is required.";
    }
    if (!program.trim()) {
      errors.program = "Program is required.";
    }
    const yr = Number(yearLevel);
    if (!yearLevel || !Number.isInteger(yr) || yr < 1 || yr > 10) {
      errors.yearLevel = "Choose a year level from 1 to 10.";
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!student || !isDirty || saving) return;
    setServerError(null);
    if (!validate()) return;
    setConfirmSave(true);
  };

  const performSave = async () => {
    if (!student) return;
    setSaving(true);
    setServerError(null);
    const payload: UpdateProfileRequest = {};
    if (middleName.trim() !== (student.middleName ?? "").trim()) {
      payload.middleName = middleName.trim() || null;
    }
    if (suffix.trim() !== (student.suffix ?? "").trim()) {
      payload.suffix = suffix.trim() || null;
    }
    if (college.trim() !== initialCollege.trim()) {
      payload.college = college.trim();
    }
    if (program.trim() !== (student.program ?? "").trim()) {
      payload.program = program.trim();
    }
    if (yearLevel !== (student.yearLevel ? String(student.yearLevel) : "")) {
      payload.yearLevel = Number(yearLevel);
    }

    try {
      await authService.updateMyProfile(payload);
      await refresh();
      toast.success("Profile changes saved.");
      onSaved?.();
      onClose();
    } catch (cause) {
      setServerError(describeError(cause));
      throw cause;
    } finally {
      setSaving(false);
    }
  };

  const nameParts = user.displayName.trim().split(/\s+/);
  const fallbackFirst = nameParts[0] ?? "";
  const fallbackLast = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

  return (
    <>
      <Modal
        title="Edit profile"
        size="form"
        onClose={requestClose}
        closeBlocked={saving}
        className="profile-modal"
        footer={
          <div className="profile-modal-foot">
            <Button type="button" variant="secondary" onClick={requestClose} disabled={saving}>
              Cancel
            </Button>
            {student && (
              <Button
                type="submit"
                form="edit-profile-form"
                variant="primary"
                loading={saving}
                disabled={!isDirty || saving}
              >
                {saving ? "Saving..." : "Save changes"}
              </Button>
            )}
          </div>
        }
      >
        <form id="edit-profile-form" className="profile-edit-form" onSubmit={handleSubmit} noValidate>
          <Alert kind="info">
            Locked fields are managed by the library. To request a correction, please contact library staff.
          </Alert>

          {serverError && <Alert kind="error">{serverError}</Alert>}

          <div className="profile-edit-grid">
            <LockedField label="First name" value={student?.firstName ?? fallbackFirst} />
            <LockedField label="Last name" value={student?.lastName ?? fallbackLast} />
            <LockedField label="Email" value={user.email} />
            <div className="field profile-display-field">
              <span className="label">Account status</span>
              <div className="profile-readonly-value">
                <StatusBadge status={user.accountStatus} />
                <LockKeyhole size={15} aria-hidden="true" />
              </div>
            </div>
            <div className="field profile-display-field">
              <span className="label">Email status</span>
              <div className="profile-readonly-value">
                <span className={`profile-verification ${isEmailVerified ? "is-verified" : "is-unverified"}`}>
                  {isEmailVerified ? <CheckCircle2 size={15} aria-hidden="true" /> : <AlertCircle size={15} aria-hidden="true" />}
                  {isEmailVerified ? "Verified" : "Not yet verified"}
                </span>
                <LockKeyhole size={15} aria-hidden="true" />
              </div>
            </div>

            {student ? (
              <>
                <LockedField label="Student number" value={student.studentNumber} />

                <label className="field">
                  <span className="label">Middle name</span>
                  <input
                    className="input"
                    type="text"
                    value={middleName}
                    onChange={(e) => {
                      setMiddleName(e.target.value);
                      if (fieldErrors.middleName) setFieldErrors((prev) => ({ ...prev, middleName: "" }));
                    }}
                    placeholder="Optional"
                    aria-invalid={Boolean(fieldErrors.middleName)}
                    disabled={saving}
                  />
                  {fieldErrors.middleName && <span className="field-err">{fieldErrors.middleName}</span>}
                </label>

                <label className="field">
                  <span className="label">Suffix</span>
                  <input
                    className="input"
                    type="text"
                    value={suffix}
                    onChange={(e) => {
                      setSuffix(e.target.value);
                      if (fieldErrors.suffix) setFieldErrors((prev) => ({ ...prev, suffix: "" }));
                    }}
                    placeholder="e.g. Jr., III (optional)"
                    aria-invalid={Boolean(fieldErrors.suffix)}
                    disabled={saving}
                  />
                  {fieldErrors.suffix && <span className="field-err">{fieldErrors.suffix}</span>}
                </label>

                <label className="field">
                  <span className="label">College</span>
                  <select
                    className="select"
                    value={college}
                    onChange={(e) => {
                      const nextCollege = e.target.value;
                      setCollege(nextCollege);
                      const nextObj = MOCK_COLLEGES.find((c) => c.name === nextCollege);
                      if (nextObj && !nextObj.courses.some((c) => c.name === program)) {
                        setProgram(nextObj.courses[0]?.name ?? "");
                      }
                      if (fieldErrors.college) setFieldErrors((prev) => ({ ...prev, college: "" }));
                    }}
                    aria-invalid={Boolean(fieldErrors.college)}
                    disabled={saving}
                  >
                    <option value="">Select college</option>
                    {college && !MOCK_COLLEGES.some((c) => c.name === college) && (
                      <option value={college}>{college}</option>
                    )}
                    {MOCK_COLLEGES.map((c) => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                  {fieldErrors.college && <span className="field-err">{fieldErrors.college}</span>}
                </label>

                <label className="field">
                  <span className="label">Program / Course</span>
                  {programOptions.length > 0 ? (
                    <select
                      className="select"
                      value={program}
                      onChange={(e) => {
                        setProgram(e.target.value);
                        if (fieldErrors.program) setFieldErrors((prev) => ({ ...prev, program: "" }));
                      }}
                      aria-invalid={Boolean(fieldErrors.program)}
                      disabled={saving}
                    >
                      <option value="">Select program</option>
                      {programOptions.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="input"
                      type="text"
                      value={program}
                      onChange={(e) => {
                        setProgram(e.target.value);
                        if (fieldErrors.program) setFieldErrors((prev) => ({ ...prev, program: "" }));
                      }}
                      aria-invalid={Boolean(fieldErrors.program)}
                      disabled={saving}
                    />
                  )}
                  {fieldErrors.program && <span className="field-err">{fieldErrors.program}</span>}
                </label>

                <label className="field">
                  <span className="label">Year level</span>
                  <select
                    className="select"
                    value={yearLevel}
                    onChange={(e) => {
                      setYearLevel(e.target.value);
                      if (fieldErrors.yearLevel) setFieldErrors((prev) => ({ ...prev, yearLevel: "" }));
                    }}
                    aria-invalid={Boolean(fieldErrors.yearLevel)}
                    disabled={saving}
                  >
                    <option value="">Select year level</option>
                    {YEAR_LEVELS.map((y) => (
                      <option key={y} value={String(y)}>Year {y}</option>
                    ))}
                  </select>
                  {fieldErrors.yearLevel && <span className="field-err">{fieldErrors.yearLevel}</span>}
                </label>
              </>
            ) : (
              <>
                <LockedField label="Role" value={user.role} />
                {user.librarian?.employeeNumber && (
                  <LockedField label="Employee number" value={user.librarian.employeeNumber} />
                )}
                {user.roles && user.roles.length > 0 && (
                  <LockedField label="Assigned roles" value={user.roles.map((r) => r.name).join(", ")} />
                )}
              </>
            )}
          </div>
        </form>
      </Modal>

      {confirmSave && (
        <ConfirmDialog
          title="Save these changes?"
          message="Your updated profile details will be saved to your account."
          confirmLabel="Save changes"
          variant="positive"
          onClose={() => setConfirmSave(false)}
          onConfirm={performSave}
        />
      )}

      {confirmDiscard && (
        <ConfirmDialog
          title="Discard changes?"
          message="You have unsaved edits. Closing now will discard them."
          confirmLabel="Discard"
          variant="destructive"
          onClose={() => setConfirmDiscard(false)}
          onConfirm={() => {
            setConfirmDiscard(false);
            onClose();
          }}
        />
      )}
    </>
  );
}
