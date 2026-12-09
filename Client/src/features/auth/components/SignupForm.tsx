import { useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import { useNavigate } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import Modal from "@/components/ui/Modal";
import { CheckboxField, InputField } from "@/components/forms/FormField";
import CustomSelect from "@/components/forms/CustomSelect";
import { ROUTES } from "@/app/routeConfig";
import { MOCK_COLLEGES } from "@/constants/academicPrograms";
import * as authService from "@/services/authService";
import { describeError } from "@/utils/errors";
import { validateSignup, type FieldErrors, type SignupValues } from "../authSchemas";
import PasswordStrength from "./PasswordStrength";
import { PrivacyContent, TermsContent } from "./LegalContent";

const EMPTY: SignupValues = {
  firstName: "", middleName: "", lastName: "", suffix: "", studentNumber: "", college: "", program: "",
  yearLevel: "", email: "", password: "", confirm: "", consent: false,
};

const SUFFIX_OPTIONS = [
  { value: "", label: "None" },
  { value: "Jr.", label: "Jr." },
  { value: "Sr.", label: "Sr." },
  { value: "II", label: "II" },
  { value: "III", label: "III" },
  { value: "IV", label: "IV" },
  { value: "V", label: "V" },
];

const YEAR_LEVEL_OPTIONS = [
  { value: "1", label: "1st Year" },
  { value: "2", label: "2nd Year" },
  { value: "3", label: "3rd Year" },
  { value: "4", label: "4th Year" },
  { value: "5", label: "5th Year" },
];

const COLLEGE_OPTIONS = MOCK_COLLEGES.map((c) => ({ value: c.name, label: c.name }));

type LegalDoc = "terms" | "privacy" | null;

// Public signup always creates a STUDENT. No role is ever sent (A1).
export default function SignupForm() {
  const navigate = useNavigate();
  const [v, setV] = useState<SignupValues>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [legal, setLegal] = useState<LegalDoc>(null);
  const [confirming, setConfirming] = useState(false);

  // TEMPORARY: colleges come from mock data until the backend provides them.
  const courses = MOCK_COLLEGES.find((c) => c.name === v.college)?.courses ?? [];

  const text = (k: Exclude<keyof SignupValues, "consent">) => ({
    value: v[k],
    error: errors[k],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }),
  });

  const openLegal = (doc: Exclude<LegalDoc, null>) => (e: MouseEvent) => {
    // The links sit inside the checkbox label, so stop the click from toggling the checkbox.
    e.preventDefault();
    e.stopPropagation();
    setLegal(doc);
  };

  const register = async () => {
    setBusy(true);
    try {
      const res = await authService.register({
        email: v.email.trim(),
        password: v.password,
        studentNumber: v.studentNumber.trim(),
        firstName: v.firstName.trim(),
        middleName: v.middleName.trim() || null,
        lastName: v.lastName.trim(),
        suffix: v.suffix.trim() || null,
        college: v.college,
        program: v.program, // the selected course
        yearLevel: Number(v.yearLevel),
        termsAccepted: v.consent,
        privacyPolicyAccepted: v.consent,
      });
      const cooldownSec = res.cooldownSeconds ?? 60;
      const resendUntil = Date.now() + cooldownSec * 1000;
      try {
        sessionStorage.setItem(`prestar:otp-cooldown:${res.email.toLowerCase()}`, String(resendUntil));
      } catch {
        // ignore storage restrictions
      }
      navigate(ROUTES.verificationPending, { state: { email: res.email, resendUntil } });
    } catch (err) {
      setFormError(describeError(err));
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateSignup(v);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setConfirming(true);
  };

  return (
    <>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="form-row">
          <InputField label="First name" required autoComplete="given-name" {...text("firstName")} />
          <InputField label="Last name" required autoComplete="family-name" {...text("lastName")} />
        </div>
        <div className="form-row">
          <InputField label="Middle name" {...text("middleName")} />
          <CustomSelect
            label="Suffix"
            value={v.suffix}
            options={SUFFIX_OPTIONS}
            placeholder="None"
            error={errors.suffix}
            onChange={(next) => {
              setV({ ...v, suffix: next });
              if (errors.suffix) setErrors({ ...errors, suffix: "" });
            }}
          />
        </div>
        <div className="form-row">
          <InputField label="Student number" required placeholder="2026-00123" {...text("studentNumber")} />
          <CustomSelect
            label="Year level"
            required
            value={v.yearLevel}
            options={YEAR_LEVEL_OPTIONS}
            placeholder="Select year level"
            error={errors.yearLevel}
            onChange={(next) => {
              setV({ ...v, yearLevel: next });
              if (errors.yearLevel) setErrors({ ...errors, yearLevel: "" });
            }}
          />
        </div>
        <div className="form-row">
          <CustomSelect
            label="College"
            required
            value={v.college}
            options={COLLEGE_OPTIONS}
            placeholder="Select your college"
            error={errors.college}
            onChange={(next) => {
              setV({ ...v, college: next, program: "" });
              if (errors.college || errors.program) {
                setErrors({ ...errors, college: "", program: "" });
              }
            }}
          />
          <CustomSelect
            label="Course"
            required
            value={v.program}
            options={courses.map((c) => ({ value: c.name, label: c.name }))}
            placeholder={v.college ? "Select your course" : "Select a college first"}
            disabled={!v.college}
            error={errors.program}
            onChange={(next) => {
              setV({ ...v, program: next });
              if (errors.program) setErrors({ ...errors, program: "" });
            }}
          />
        </div>
        <InputField label="School email" type="email" required autoComplete="email" {...text("email")} />
        <div className="form-row">
          <InputField label="Password" type="password" required autoComplete="new-password" {...text("password")} />
          <InputField label="Confirm password" type="password" required autoComplete="new-password" {...text("confirm")} />
        </div>
        <PasswordStrength password={v.password} />
        <CheckboxField
          label={
            <>
              I agree to the{" "}
              <button type="button" className="link-btn" onClick={openLegal("terms")}>
                Terms
              </button>{" "}
              and the{" "}
              <button type="button" className="link-btn" onClick={openLegal("privacy")}>
                Privacy Policy
              </button>
              .
            </>
          }
          checked={v.consent}
          error={errors.consent}
          onChange={(e) => setV({ ...v, consent: e.target.checked })}
        />
        {formError && <Alert kind="error">{formError}</Alert>}
        <Button type="submit" block loading={busy}>
          Create account
        </Button>
      </form>

      {confirming && (
        <ConfirmDialog
          title="Create your student account?"
          message="You will need to verify your email with a code."
          details={[{ label: "Account email", value: v.email.trim() }]}
          confirmLabel="Create account"
          loading={busy}
          onClose={() => setConfirming(false)}
          onConfirm={register}
        />
      )}

      {legal && (
        <Modal
          title={legal === "terms" ? "Terms of use" : "Privacy Policy"}
          onClose={() => setLegal(null)}
          wide
          footer={
            <>
              <Button type="button" variant="ghost" onClick={() => setLegal(null)}>
                Close
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setV({ ...v, consent: true });
                  setErrors({ ...errors, consent: "" });
                  setLegal(null);
                }}
              >
                I agree
              </Button>
            </>
          }
        >
          {legal === "terms" ? <TermsContent /> : <PrivacyContent />}
        </Modal>
      )}
    </>
  );
}