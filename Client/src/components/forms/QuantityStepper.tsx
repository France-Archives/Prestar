import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";

export interface QuantityStepperProps {
  label?: string;
  value: number;
  min?: number;
  max: number;
  disabled?: boolean;
  hint?: string | null;
  compact?: boolean;
  onChange: (next: number) => void;
}

export default function QuantityStepper({
  label = "Quantity",
  value,
  min = 1,
  max,
  disabled = false,
  hint = null,
  compact = false,
  onChange,
}: QuantityStepperProps) {
  const inputId = useId();
  const safeMax = Math.max(min, max);
  const clamped = Math.min(safeMax, Math.max(min, value));
  const [draft, setDraft] = useState(String(clamped));

  useEffect(() => {
    setDraft(String(clamped));
  }, [clamped]);

  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const next = Number.isFinite(parsed)
      ? Math.min(safeMax, Math.max(min, parsed))
      : clamped;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  const step = (delta: number) => {
    if (disabled) return;
    const next = Math.min(safeMax, Math.max(min, clamped + delta));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Enter") {
      commit(draft);
    }
  };

  const decDisabled = disabled || clamped <= min;
  const incDisabled = disabled || clamped >= safeMax;

  return (
    <div className={`qty-stepper${compact ? " qty-stepper--compact" : ""}`}>
      {label && (
        <label className="qty-stepper__label" htmlFor={inputId}>
          {label}
        </label>
      )}
      <div className="qty-stepper__control" role="group" aria-label={label || "Quantity"}>
        <button
          type="button"
          className="qty-stepper__btn"
          aria-label="Decrease quantity"
          disabled={decDisabled}
          onClick={() => step(-1)}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          className="qty-stepper__input"
          min={min}
          max={safeMax}
          value={draft}
          disabled={disabled}
          aria-label={label || "Quantity"}
          onChange={(event) => {
            const raw = event.target.value;
            setDraft(raw);
            if (/^\d+$/.test(raw)) {
              const parsed = Number.parseInt(raw, 10);
              const next = Math.min(safeMax, Math.max(min, parsed));
              if (next !== value) onChange(next);
            }
          }}
          onBlur={() => commit(draft)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className="qty-stepper__btn"
          aria-label="Increase quantity"
          disabled={incDisabled}
          onClick={() => step(1)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {hint && <p className="qty-stepper__hint">{hint}</p>}
    </div>
  );
}
