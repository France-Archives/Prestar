import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useReducedMotion } from "motion/react";
import { CheckCircle2, MailCheck } from "lucide-react";
import Button from "@/components/common/Button";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import AuthLayout from "@/layouts/AuthLayout";
import * as authService from "@/services/authService";
import { ApiError, describeError } from "@/utils/errors";

interface PendingState {
  email?: string;
  resendUntil?: number;
}

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60; // matches Server/services/signupService.js cooldown_seconds

function cooldownKey(email: string): string {
  return `prestar:otp-cooldown:${email.trim().toLowerCase()}`;
}

function readStoredCooldown(email: string): number {
  if (!email) return 0;
  try {
    const raw = sessionStorage.getItem(cooldownKey(email));
    const ts = raw ? Number(raw) : 0;
    return Number.isFinite(ts) && ts > Date.now() ? ts : 0;
  } catch {
    return 0;
  }
}

function saveStoredCooldown(email: string, untilMs: number): void {
  if (!email) return;
  try {
    if (untilMs > Date.now()) {
      sessionStorage.setItem(cooldownKey(email), String(untilMs));
    } else {
      sessionStorage.removeItem(cooldownKey(email));
    }
  } catch {
    // ignore storage restrictions
  }
}

function formatCountdown(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function readErrorMeta(error: unknown): { remainingAttempts?: number; retryAfterSeconds?: number; resendLimitReached?: boolean } {
  const details = error instanceof ApiError ? error.details : undefined;
  if (!details || typeof details !== "object") return {};
  const record = details as Record<string, unknown>;
  return {
    remainingAttempts: typeof record.remainingAttempts === "number" ? record.remainingAttempts : undefined,
    retryAfterSeconds: typeof record.retryAfterSeconds === "number" ? record.retryAfterSeconds : undefined,
    resendLimitReached: record.resendLimitReached === true,
  };
}

// The response to "resend" is always generic (no account enumeration).
export default function VerificationPendingPage() {
  const state = (useLocation().state ?? {}) as PendingState;
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const toast = useToast();
  const reducedMotion = Boolean(useReducedMotion());
  const pendingEmail = state.email?.trim() || (user && !user.emailVerified ? user.email : "");
  const [digits, setDigits] = useState<string[]>(() => Array(OTP_LENGTH).fill(""));
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [codeLocked, setCodeLocked] = useState(false);
  const [resendLimitReached, setResendLimitReached] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [resendUntil, setResendUntil] = useState<number>(() => {
    const fromState = typeof state.resendUntil === "number" && state.resendUntil > Date.now() ? state.resendUntil : 0;
    const fromStorage = readStoredCooldown(pendingEmail);
    return Math.max(fromState, fromStorage);
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const cooldown = resendUntil > nowMs ? Math.ceil((resendUntil - nowMs) / 1000) : 0;

  // Sync persisted cooldown if pendingEmail changes (e.g. re-entry)
  useEffect(() => {
    if (!pendingEmail) return;
    const fromState = typeof state.resendUntil === "number" && state.resendUntil > Date.now() ? state.resendUntil : 0;
    const fromStorage = readStoredCooldown(pendingEmail);
    const next = Math.max(fromState, fromStorage);
    if (next > Date.now()) {
      saveStoredCooldown(pendingEmail, next);
      setResendUntil((prev) => Math.max(prev, next));
    }
  }, [pendingEmail, state.resendUntil]);

  // Only reveal "already verified" for the currently authenticated user's own email (preserves anti-enumeration).
  const alreadyVerified = Boolean(
    !verified
    && user?.emailVerified
    && (!state.email || user.email.toLowerCase() === state.email.toLowerCase()),
  );

  const code = digits.join("");
  const isComplete = digits.every((d) => d.length === 1);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= resendUntil) {
        setResendUntil(0);
        if (pendingEmail) saveStoredCooldown(pendingEmail, 0);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown, resendUntil, pendingEmail]);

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

  useEffect(() => {
    if (!verified) return;
    const delay = reducedMotion ? 400 : 1400;
    const timer = window.setTimeout(() => {
      navigate(ROUTES.student.dashboard, { replace: true });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [verified, reducedMotion, navigate]);

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (!pendingEmail || !isComplete || verifying) return;
    setVerifying(true);
    setVerificationError(null);
    try {
      await authService.verifyEmail({ email: pendingEmail, code });
      saveStoredCooldown(pendingEmail, 0);
      setResendUntil(0);
      setCodeLocked(false);
      setResendLimitReached(false);
      await refresh();
      setVerified(true);
      // Clear pending signup email from history state so Back/reload cannot reopen it.
      navigate(ROUTES.verificationPending, { replace: true, state: null });
    } catch (e) {
      const msg = describeError(e);
      const meta = readErrorMeta(e);
      if (meta.remainingAttempts === 0 || /too many failed attempts/i.test(msg)) {
        setCodeLocked(true);
      }
      setVerificationError(msg);
      setShakeKey((k) => k + 1);
    } finally {
      setVerifying(false);
    }
  };

  const resend = async () => {
    if (!pendingEmail || busy || cooldown > 0) return;
    setBusy(true);
    try {
      const res = await authService.resendVerification({ email: pendingEmail });
      const seconds = res.cooldownSeconds ?? RESEND_COOLDOWN_SECONDS;
      const until = Date.now() + seconds * 1000;
      saveStoredCooldown(pendingEmail, until);
      setNowMs(Date.now());
      setResendUntil(until);
      setCodeLocked(false);
      setResendLimitReached(false);
      setVerificationError(null);
      setDigits(Array(OTP_LENGTH).fill(""));
      inputRefs.current[0]?.focus();
      toast.success("Verification code resent. Check your inbox.");
    } catch (e) {
      const msg = describeError(e);
      const meta = readErrorMeta(e);
      const match = msg.match(/wait\s+(\d+)\s+second/i);
      const waitSecs = meta.retryAfterSeconds ?? (match ? Number(match[1]) : null);
      if (waitSecs && waitSecs > 0) {
        const until = Date.now() + waitSecs * 1000;
        saveStoredCooldown(pendingEmail, until);
        setNowMs(Date.now());
        setResendUntil(until);
      }
      if (meta.resendLimitReached || /maximum of \d+ otp/i.test(msg)) {
        setResendLimitReached(true);
      }
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  // No pending signup email in route state (and not already verified): redirect to /login.
  if (!verified && !alreadyVerified && !pendingEmail) {
    return <Navigate to={ROUTES.login} replace />;
  }

  const cooldownLabel = cooldown > 0 ? formatCountdown(cooldown) : null;

  return (
    <AuthLayout
      icon={verified || alreadyVerified ? <CheckCircle2 size={24} strokeWidth={2} /> : <MailCheck size={22} strokeWidth={1.9} />}
      title={
        verified
          ? "Email verified"
          : alreadyVerified
            ? "This email is already verified"
            : "Check your email"
      }
      subtitle={
        verified
          ? "Taking you to your dashboard…"
          : alreadyVerified
            ? "Your account is active and ready to use."
            : `We sent a code to ${pendingEmail}`
      }
      footer={
        verified || alreadyVerified ? undefined : (
          <Link to={ROUTES.login} className="auth-verify-back">
            Back to log in
          </Link>
        )
      }
    >
      <div className="auth-verify">
        {verified ? (
          <div className="stack">
            <Button
              type="button"
              block
              onClick={() => navigate(ROUTES.student.dashboard, { replace: true })}
            >
              Go now
            </Button>
          </div>
        ) : alreadyVerified ? (
          <div className="stack">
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

              <p className="auth-verify__expiry">Code expires in 5 minutes.</p>

              {verificationError && (
                <p className="field-err auth-verify__err" role="alert">
                  {verificationError}
                </p>
              )}

              {!verificationError && codeLocked && (
                <p className="field-err auth-verify__err" role="alert">
                  Too many failed attempts. Please request a new code.
                </p>
              )}

              {resendLimitReached && cooldownLabel && (
                <p className="field-err auth-verify__err" role="alert">
                  Maximum of 5 OTP emails reached. Try again in {cooldownLabel}.
                </p>
              )}

              <Button
                type="submit"
                block
                loading={verifying}
                disabled={busy || verifying || codeLocked || !pendingEmail || !isComplete}
              >
                {verifying ? "Verifying…" : "Verify email"}
              </Button>
            </form>

            {pendingEmail && (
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
