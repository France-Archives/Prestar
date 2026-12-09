import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";

interface OtpInputProps {
  value: string;
  onChange: (next: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  shakeKey?: number;
  autoFocus?: boolean;
  ariaLabel?: string;
}

function toDigits(value: string, length: number): string[] {
  const cleaned = value.replace(/\D/g, "").slice(0, length);
  return Array.from({ length }, (_, idx) => cleaned[idx] ?? "");
}

export default function OtpInput({
  value,
  onChange,
  length = 6,
  disabled = false,
  invalid = false,
  shakeKey = 0,
  autoFocus = false,
  ariaLabel = "6-digit verification code",
}: OtpInputProps) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = toDigits(value, length);

  useEffect(() => {
    if (autoFocus) {
      inputRefs.current[0]?.focus();
    }
  }, [autoFocus]);

  const emit = (nextDigits: string[]) => {
    onChange(nextDigits.join(""));
  };

  const setDigitAt = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");

    if (cleaned.length > 1) {
      const next = [...digits];
      const start = cleaned.length >= length ? 0 : index;
      for (let i = 0; i < cleaned.length && start + i < length; i++) {
        next[start + i] = cleaned[i];
      }
      emit(next);
      const focusIdx = Math.min(length - 1, start + cleaned.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    emit(next);
    if (cleaned && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (digits[index]) {
        e.preventDefault();
        const next = [...digits];
        next[index] = "";
        emit(next);
      } else if (index > 0) {
        e.preventDefault();
        const next = [...digits];
        next[index - 1] = "";
        emit(next);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < length - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    const next = [...digits];
    const start = pasted.length >= length ? 0 : index;
    for (let i = 0; i < pasted.length && start + i < length; i++) {
      next[start + i] = pasted[i];
    }
    emit(next);
    const focusIdx = Math.min(length - 1, start + pasted.length - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  return (
    <div
      key={shakeKey}
      className={`auth-otp-group${shakeKey > 0 && invalid ? " is-shaking" : ""}`}
      role="group"
      aria-label={ariaLabel}
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(node) => { inputRefs.current[index] = node; }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={length}
          value={digit}
          disabled={disabled}
          aria-label={`Digit ${index + 1} of ${length}`}
          aria-invalid={invalid || undefined}
          className={`input auth-otp-box${invalid ? " is-invalid" : ""}`}
          onChange={(event) => setDigitAt(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={(event) => handlePaste(index, event)}
          onFocus={(event) => event.currentTarget.select()}
        />
      ))}
    </div>
  );
}
