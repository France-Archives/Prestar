import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { KeyRound, MailCheck } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import { InputField } from "@/components/forms/FormField";
import { ROUTES } from "@/app/routeConfig";
import { useToast } from "@/hooks/useToast";
import AuthLayout from "@/layouts/AuthLayout";
import * as authService from "@/services/authService";
import { ApiError, describeError, toApiError } from "@/utils/errors";
import { validateEmail } from "@/utils/validators";
import OtpInput from "../components/OtpInput";
import {
  cooldownAfterResendFailure,
  formatCooldown,
  mapResetPasswordError,
  tickCooldown,
  validateNewPassword,
  type ResetPasswordErrors,
} from "../passwordResetFlow";

interface ResetRouteState {
  email?: unknown;
  cooldownSeconds?: unknown;
  message?: unknown;
}

function isRouteState(value: unknown): value is ResetRouteState {
  return typeof value === "object" && value !== null;
}

function readErrorMeta(error: unknown): { remainingAttempts?: number; sessionExpired?: boolean } {
  const details = error instanceof ApiError ? error.details : undefined;
  if (!details || typeof details !== "object") return {};
  const record = details as Record<string, unknown>;
  return {
    remainingAttempts: typeof record.remainingAttempts === "number" ? record.remainingAttempts : undefined,
    sessionExpired: record.sessionExpired === true,
  };
}

export default function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const routeState = isRouteState(location.state) ? location.state : {};
  const carriedEmail = typeof routeState.email === "string" ? routeState.email.trim() : "";
  const sentMessage = typeof routeState.message === "string" ? routeState.message : null;
  const initialCooldown = typeof routeState.cooldownSeconds === "number"
    ? Math.max(0, Math.floor(routeState.cooldownSeconds))
    : 0;

  const [email, setEmail] = useState(carriedEmail);
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [errors, setErrors] = useState<ResetPasswordErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [codeLocked, setCodeLocked] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const step: "code" | "password" = resetToken ? "password" : "code";

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => setCooldown(tickCooldown), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown > 0]);

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const emailError = validateEmail(email);
    const otpError = /^\d{6}$/.test(otp) ? undefined : "Enter the 6-digit code.";
    setErrors({ email: emailError ?? undefined, otp: otpError });
    setFormError(null);
    if (emailError || otpError) {
      if (otpError) setShakeKey((k) => k + 1);
      return;
    }

    setVerifying(true);
    try {
      const result = await authService.verifyResetCode({ email: email.trim(), otp });
      setResetToken(result.resetToken);
      setErrors({});
      setFormError(null);
      setCodeLocked(false);
    } catch (error) {
      const apiError = toApiError(error);
      const msg = describeError(apiError);
      const meta = readErrorMeta(apiError);
      if (meta.remainingAttempts === 0 || /too many failed attempts/i.test(msg)) {
        setCodeLocked(true);
      }
      if (apiError.status === 429) {
        setFormError(msg);
        setCooldown((current) => cooldownAfterResendFailure(current, apiError.status));
      } else {
        setErrors({ otp: msg });
        setShakeKey((k) => k + 1);
      }
    } finally {
      setVerifying(false);
    }
  };

  const submitNewPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!resetToken) return;
    const pwErrors = validateNewPassword({ password, confirmPassword });
    setErrors(pwErrors);
    setFormError(null);
    if (Object.keys(pwErrors).length > 0) return;

    setBusy(true);
    try {
      await authService.resetPassword({
        email: email.trim(),
        resetToken,
        password,
        confirmPassword,
      });
      toast.success("Password updated. You can now log in.");
      navigate(ROUTES.login, { replace: true, state: { email: email.trim() } });
    } catch (error) {
      const apiError = toApiError(error);
      const meta = readErrorMeta(apiError);
      if (meta.sessionExpired || /session has expired/i.test(apiError.message)) {
        setResetToken(null);
        setOtp("");
        setPassword("");
        setConfirmPassword("");
        setErrors({ otp: describeError(apiError) });
        setShakeKey((k) => k + 1);
        return;
      }
      const mapped = mapResetPasswordError(error);
      setErrors(mapped.fieldErrors);
      setFormError(mapped.formError);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    const emailError = validateEmail(email);
    setErrors((current) => ({ ...current, email: emailError ?? undefined }));
    setFormError(null);
    setResendMessage(null);
    if (emailError) return;

    setResending(true);
    try {
      const response = await authService.forgotPassword({ email: email.trim() });
      setCooldown(response.cooldownSeconds ?? 120);
      setResendMessage(response.message ?? "If that email is registered, a reset code has been sent.");
      setCodeLocked(false);
      setOtp("");
      setErrors({});
    } catch (error) {
      const apiError = toApiError(error);
      setFormError(describeError(apiError));
      if (apiError.status === 429) {
        setCooldown((current) => cooldownAfterResendFailure(current, apiError.status));
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      icon={step === "password" ? <KeyRound size={22} strokeWidth={1.9} /> : <MailCheck size={22} strokeWidth={1.9} />}
      title={step === "password" ? "Choose a new password" : "Check your email"}
      subtitle={
        step === "password"
          ? "Enter a new password for your account."
          : carriedEmail
            ? `We sent a 6-digit code to ${carriedEmail}`
            : "Enter your school email and the 6-digit code."
      }
      className="auth-shell--reset"
      footer={
        <Link to={ROUTES.login} className="auth-verify-back">
          Back to log in
        </Link>
      }
    >
      <div className="auth-reset-flow" aria-live="polite">
        {step === "code" ? (
          <form className="stack" onSubmit={(event) => void verifyCode(event)} noValidate>
            {!carriedEmail && (
              <InputField
                label="School email"
                type="email"
                autoComplete="email"
                autoFocus
                aria-required="true"
                value={email}
                error={errors.email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
                }}
              />
            )}
            {sentMessage && <p className="auth-verify__lead">{sentMessage}</p>}
            <OtpInput
              value={otp}
              onChange={(next) => {
                setOtp(next);
                if (errors.otp) setErrors((current) => ({ ...current, otp: undefined }));
              }}
              disabled={verifying}
              invalid={Boolean(errors.otp)}
              shakeKey={shakeKey}
              autoFocus={Boolean(carriedEmail)}
              ariaLabel="6-digit reset code"
            />
            {errors.otp && (
              <p className="field-err auth-verify__err" role="alert">
                {errors.otp}
              </p>
            )}
            {!errors.otp && codeLocked && (
              <p className="field-err auth-verify__err" role="alert">
                Too many failed attempts. Please request a new code.
              </p>
            )}
            {formError && <Alert kind="error">{formError}</Alert>}
            {resendMessage && <p className="auth-verify__lead">{resendMessage}</p>}
            <Button
              type="submit"
              block
              loading={verifying}
              disabled={verifying || resending || codeLocked || otp.length < 6}
            >
              {verifying ? "Verifying…" : "Verify code"}
            </Button>
            <p className="auth-verify__resend">
              Didn&apos;t get it?{" "}
              <button
                type="button"
                className="link-btn"
                onClick={() => void resend()}
                disabled={cooldown > 0 || resending || verifying}
              >
                {resending ? "Sending…" : cooldown > 0 ? `Resend in ${formatCooldown(cooldown)}` : "Resend code"}
              </button>
            </p>
          </form>
        ) : (
          <form className="stack" onSubmit={(event) => void submitNewPassword(event)} noValidate>
            <InputField
              label="New password"
              type="password"
              autoComplete="new-password"
              autoFocus
              aria-required="true"
              hint="Use at least 8 characters."
              value={password}
              error={errors.password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
              }}
            />
            <InputField
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              aria-required="true"
              value={confirmPassword}
              error={errors.confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (errors.confirmPassword) setErrors((current) => ({ ...current, confirmPassword: undefined }));
              }}
            />
            {formError && <Alert kind="error">{formError}</Alert>}
            <Button type="submit" block loading={busy} disabled={busy}>
              {busy ? "Resetting…" : "Reset password"}
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
