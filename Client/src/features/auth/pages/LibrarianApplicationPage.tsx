import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import { InputField } from "@/components/forms/FormField";
import { ROUTES } from "@/app/routeConfig";
import AuthLayout from "@/layouts/AuthLayout";
import * as authService from "@/services/authService";
import { describeError } from "@/utils/errors";
import { validateName, validatePassword, validatePasswordMatch, validateRequired, validateWmsuEmail } from "@/utils/validators";
import type { FieldErrors } from "../authSchemas";
import PasswordStrength from "../components/PasswordStrength";

const EMPTY = { firstName: "", lastName: "", email: "", employeeNumber: "", password: "", confirm: "" };
type Values = typeof EMPTY;

export function validateApplication(v: Values): FieldErrors {
  const checks: [string, string | null][] = [
    ["firstName", validateName(v.firstName, "First name")],
    ["lastName", validateName(v.lastName, "Last name")],
    ["email", validateWmsuEmail(v.email)],
    ["employeeNumber", validateRequired(v.employeeNumber, "Employee number", 50)],
    ["password", validatePassword(v.password)],
    ["confirm", validatePasswordMatch(v.password, v.confirm)],
  ];
  return Object.fromEntries(checks.filter(([, message]) => message)) as FieldErrors;
}

// Public page. The application only reaches admins after the emailed code is confirmed.
export default function LibrarianApplicationPage() {
  const [step, setStep] = useState<"form" | "code" | "done">("form");
  const [v, setV] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const email = v.email.trim();

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const field = (k: keyof Values) => ({
    value: v[k],
    error: errors[k],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }),
  });

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateApplication(v);
    setErrors(found);
    if (Object.keys(found).length) return;
    void run(async () => {
      const sent = await authService.applyAsLibrarian({
        firstName: v.firstName.trim(), lastName: v.lastName.trim(), email,
        employeeNumber: v.employeeNumber.trim(), password: v.password,
      });
      setWait(sent.cooldownSeconds);
      setStep("code");
    });
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await authService.verifyLibrarianApplication({ email, code });
      setStep("done");
    });
  };

  const resend = () =>
    run(async () => {
      const sent = await authService.resendLibrarianApplicationCode(email);
      setWait(sent.cooldownSeconds);
      setNotice("A new code was sent.");
    });

  return (
    <AuthLayout
      title="Apply as librarian"
      subtitle={step === "code" ? `We sent a code to ${email}.` : "WMSU library staff only. An admin reviews every application."}
      footer={<Link to={ROUTES.login}>Back to log in</Link>}
    >
      {step === "form" && (
        <form className="stack" onSubmit={submit} noValidate>
          <div className="form-row">
            <InputField label="First name" required autoComplete="given-name" {...field("firstName")} />
            <InputField label="Last name" required autoComplete="family-name" {...field("lastName")} />
          </div>
          <InputField label="WMSU email" type="email" required autoComplete="email" {...field("email")} />
          <InputField label="Employee number" required {...field("employeeNumber")} />
          <div className="form-row">
            <InputField label="Password" type="password" required autoComplete="new-password" {...field("password")} />
            <InputField label="Confirm password" type="password" required autoComplete="new-password" {...field("confirm")} />
          </div>
          <PasswordStrength password={v.password} />
          {error && <Alert kind="error">{error}</Alert>}
          <Button type="submit" block loading={busy}>Send code</Button>
        </form>
      )}
      {step === "code" && (
        <form className="stack" onSubmit={verify}>
          <InputField
            label="One-time code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          {notice && <Alert kind="ok">{notice}</Alert>}
          {error && <Alert kind="error">{error}</Alert>}
          <Button type="submit" block loading={busy} disabled={code.length !== 6}>Submit application</Button>
          <Button type="button" variant="ghost" onClick={() => void resend()} disabled={busy || wait > 0}>
            {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
          </Button>
        </form>
      )}
      {step === "done" && (
        <div className="stack">
          <Alert kind="ok">Application sent.</Alert>
          <p>You will get an email at {email} once an admin reviews it.</p>
        </div>
      )}
    </AuthLayout>
  );
}
