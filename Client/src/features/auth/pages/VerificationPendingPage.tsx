import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { MailCheck } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import { InputField } from "@/components/forms/FormField";
import { ROUTES } from "@/app/routeConfig";
import { useToast } from "@/hooks/useToast";
import AuthLayout from "@/layouts/AuthLayout";
import * as authService from "@/services/authService";
import { describeError } from "@/utils/errors";

interface PendingState {
  email?: string;
}

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 120; // matches Server/services/signupService.js cooldown_seconds

// The response to "resend" is always generic (no account enumeration).
export default function VerificationPendingPage() {
  const state = (useLocation().state ?? {}) as PendingState;
  const toast = useToast();
  // Opened directly (bookmark, new tab) there is no email in the route state, so ask for it.
  const [typedEmail, setTypedEmail] = useState("");
  const email = state.email ?? typedEmail.trim();
  const [digits, setDigits] = useState<string[]>(() => Array(OTP_LENGTH).fill(""));
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const code = digits.join("");
  const isComplete = digits.every((d) => d.length === 1);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const setDigitAt = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    setVerificationError(null);

    if (cleaned.length > 1) {
      // Handle autofill or multi-character input
      const next = [...digits];
      const start = cleaned.length >= OTP_LENGTH ? 0 : index;
      for (let i = 0; i < cleaned.length && start + i < OTP_LENGTH; i++) {
        next[start + i] = cleaned[i];
      }
      setDigits(next);
      const focusIdx = Math.min(OTP_LENGTH - 1, start + cleaned.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (cleaned && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (digits[index]) {
        e.preventDefault();
        const next = [...digits];
        next[index] = "";
        setDigits(next);
        setVerificationError(null);
      } else if (index > 0) {
        e.preventDefault();
        const next = [...digits];
        next[index - 1] = "";
        setDigits(next);
        setVerificationError(null);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    const next = [...digits];
    const start = pasted.length >= OTP_LENGTH ? 0 : index;
    for (let i = 0; i < pasted.length && start + i < OTP_LENGTH; i++) {
      next[start + i] = pasted[i];
    }
    setDigits(next);
    setVerificationError(null);
    const focusIdx = Math.min(OTP_LENGTH - 1, start + pasted.length - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (!email || !isComplete || verifying) return;
    setVerifying(true);
    setVerificationError(null);
    try {
      await authService.verifyEmail({ email, code });
      setVerified(true);
    } catch (e) {
      setVerificationError(describeError(e));
      setShakeKey((k) => k + 1);
    } finally {
      setVerifying(false);
    }
  };

  const resend = async () => {
    if (!email || busy || cooldown > 0) return;
    setBusy(true);
    try {
      await authService.resendVerification({ email });
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success("Verification code resent. Check your inbox.");
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const cooldownLabel = cooldown > 0
    ? `${Math.floor(cooldown / 60)}:${String(cooldown % 60).padStart(2, "0")}`
    : null;

  return (
    <AuthLayout
      icon={<MailCheck size={22} strokeWidth={1.9} />}
      title="Check your email"
      subtitle={state.email ? `We sent a code to ${state.email}` : "We sent a verification code to your email."}
      footer={
        <Link to={ROUTES.login} className="auth-verify-back">
          Back to log in
        </Link>
      }
    >
      <div className="auth-verify">
        {verified ? (
          <div className="stack">
            <Alert kind="ok">Your email has been verified.</Alert>
            <p className="auth-verify__lead">You can now log in and browse the catalog.</p>
            <Link to={ROUTES.login} className="btn btn-primary auth-verify__login-btn">
              Log in
            </Link>
          </div>
        ) : (
          <>
            <p className="auth-verify__lead">
              Enter the 6-digit code to activate your account.
            </p>

            <form className="stack" onSubmit={verify} noValidate>
              {!state.email && (
                <InputField
                  label="School email"
                  type="email"
                  autoComplete="email"
                  required
                  value={typedEmail}
                  onChange={(event) => setTypedEmail(event.target.value)}
                />
              )}

              <div
                key={shakeKey}
                className={`auth-otp-group${shakeKey > 0 && verificationError ? " is-shaking" : ""}`}
                role="group"
                aria-label="6-digit verification code"
              >
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(node) => { inputRefs.current[index] = node; }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    maxLength={OTP_LENGTH}
                    value={digit}
                    disabled={verifying}
                    aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                    aria-invalid={Boolean(verificationError) || undefined}
                    className={`input auth-otp-box${verificationError ? " is-invalid" : ""}`}
                    onChange={(event) => setDigitAt(index, event.target.value)}
                    onKeyDown={(event) => handleKeyDown(index, event)}
                    onPaste={(event) => handlePaste(index, event)}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                ))}
              </div>

              {verificationError && (
                <p className="field-err auth-verify__err" role="alert">
                  {verificationError}
                </p>
              )}

              <Button
                type="submit"
                block
                loading={verifying}
                disabled={busy || verifying || !email || !isComplete}
              >
                {verifying ? "Verifying…" : "Verify email"}
              </Button>
            </form>

            {email && (
              <p className="auth-verify__resend">
                Didn&apos;t get it?{" "}
                <button
                  type="button"
                  className="link-btn"
                  disabled={busy || verifying || cooldown > 0}
                  onClick={resend}
                >
                  {cooldownLabel ? `Resend in ${cooldownLabel}` : busy ? "Sending…" : "Resend code"}
                </button>
              </p>
            )}
          </>
        )}
      </div>
    </AuthLayout>
  );
}
