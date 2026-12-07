import { useState, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CHART_COLORS, getOverdueSeverity } from "./tokens";
import "./charts.css";

export interface RadialGaugeProps {
  value: number;
  total: number;
  label?: string;
  size?: number;
  className?: string;
}

export function RadialGauge({
  value,
  total,
  label = "overdue",
  size = 168,
  className = "",
}: RadialGaugeProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [focusedDetail, setFocusedDetail] = useState(false);

  const safeValue = Math.max(0, value);
  const safeTotal = Math.max(0, total);
  const ratio = safeTotal > 0 ? Math.max(0, Math.min(1, safeValue / safeTotal)) : 0;
  const percent = Math.round(ratio * 100);
  const severity = safeValue === 0
    ? { color: CHART_COLORS.green, tone: "green" as const, label: "All clear" }
    : getOverdueSeverity(ratio);

  const radius = 64;
  const strokeWidth = 12;
  const arcLength = Math.PI * radius;
  const dashOffset = arcLength * (1 - ratio);

  const angle = Math.PI - ratio * Math.PI;
  const knobX = 100 + radius * Math.cos(angle);
  const knobY = 90 - radius * Math.sin(angle);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && focusedDetail) {
      e.preventDefault();
      setFocusedDetail(false);
    }
  };

  const detailText =
    safeTotal === 0
      ? "No active loans right now."
      : safeValue === 0
        ? `0 of ${safeTotal.toLocaleString()} active loans are past due.`
        : `${safeValue.toLocaleString()} of ${safeTotal.toLocaleString()} active loans are past due (${percent}%).`;

  return (
    <div className={`chart-gauge ${className}`} onKeyDown={handleKeyDown}>
      <button
        type="button"
        className={`chart-gauge__trigger${focusedDetail ? " is-active" : ""}`}
        onClick={() => setFocusedDetail((prev) => !prev)}
        aria-pressed={focusedDetail}
        aria-label={`${percent}% ${label}: ${detailText} Status: ${severity.label}.`}
      >
        <svg
          viewBox="0 0 200 108"
          style={{ width: "100%", maxWidth: `${size}px`, overflow: "visible" }}
          aria-hidden="true"
        >
          <path
            d="M 36 90 A 64 64 0 0 1 164 90"
            fill="none"
            stroke="var(--color-line-soft, #e7e5d8)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />

          <motion.path
            d="M 36 90 A 64 64 0 0 1 164 90"
            fill="none"
            stroke={severity.color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${arcLength}`}
            initial={reducedMotion ? false : { strokeDashoffset: arcLength }}
            animate={{ strokeDashoffset: dashOffset }}
            transition={{ duration: reducedMotion ? 0 : 0.7, ease: [0.16, 1, 0.3, 1] }}
          />

          {ratio > 0 && (
            <circle
              cx={knobX}
              cy={knobY}
              r="6.5"
              fill={severity.color}
              stroke="var(--color-paper, #fbfaf5)"
              strokeWidth="2"
            />
          )}

          <text
            x="100"
            y="72"
            textAnchor="middle"
            fill={safeValue === 0 ? "var(--color-forest-deep, #07352c)" : severity.color}
            style={{
              fontFamily: "var(--font-serif, serif)",
              fontSize: "1.85rem",
              fontWeight: 700,
            }}
          >
            {percent}%
          </text>

          <text
            x="100"
            y="90"
            textAnchor="middle"
            fill="var(--color-muted, #5e6c64)"
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            {severity.label}
          </text>
        </svg>

        {/* Always-reserved detail line: tapping toggles emphasis without changing card height */}
        <span
          className={`chart-gauge__reserved-copy${focusedDetail ? " is-highlighted" : ""}`}
          role="status"
        >
          <span>
            {focusedDetail ? (
              detailText
            ) : (
              <>
                <b>{safeValue.toLocaleString()}</b>{" "}of{" "}<b>{safeTotal.toLocaleString()}</b>{" "}active loans
              </>
            )}
          </span>
        </span>
      </button>
    </div>
  );
}
export default RadialGauge;
