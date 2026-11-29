import { motion, useReducedMotion } from "motion/react";
import { getOverdueSeverity } from "./tokens";
import { ChartEmpty } from "./ChartEmpty";
import "./charts.css";

export interface RadialGaugeProps {
  value: number; // e.g. overdue loans count
  total: number; // e.g. active loans count
  label?: string; // e.g. "overdue"
  unit?: string;
  size?: number;
  className?: string;
}

export function RadialGauge({
  value,
  total,
  label = "overdue",
  size = 200,
  className = "",
}: RadialGaugeProps) {
  const reducedMotion = useReducedMotion();

  if (total <= 0) {
    return <ChartEmpty message="No active loans to calculate overdue share." />;
  }

  const ratio = Math.max(0, Math.min(1, value / total));
  const percent = Math.round(ratio * 100);
  const severity = getOverdueSeverity(ratio);

  // 180-degree semicircular gauge from left to right
  const radius = 68;
  const strokeWidth = 12;
  const arcLength = Math.PI * radius; // length of half circle
  const dashOffset = arcLength * (1 - ratio);

  // Knob indicator position
  const angle = Math.PI - ratio * Math.PI;
  const knobX = 100 + radius * Math.cos(angle);
  const knobY = 92 - radius * Math.sin(angle);

  return (
    <div
      className={`chart-gauge ${className}`}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        padding: "8px 0 14px",
      }}
    >
      <svg
        viewBox="0 0 200 115"
        style={{ width: "100%", maxWidth: `${size}px`, overflow: "visible" }}
        role="img"
        aria-label={`${percent}% ${label}: ${value} of ${total} active loans. Status: ${severity.label}.`}
      >
        {/* Background track */}
        <path
          d="M 32 92 A 68 68 0 0 1 168 92"
          fill="none"
          stroke="var(--color-line-soft, #e7e5d8)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />

        {/* Value arc */}
        <motion.path
          d="M 32 92 A 68 68 0 0 1 168 92"
          fill="none"
          stroke={severity.color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${arcLength} ${arcLength}`}
          initial={reducedMotion ? false : { strokeDashoffset: arcLength }}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: reducedMotion ? 0 : 0.8, ease: "easeOut" }}
        />

        {/* Knob */}
        {ratio > 0 && (
          <circle
            cx={knobX}
            cy={knobY}
            r="7"
            fill={severity.color}
            stroke="#ffffff"
            strokeWidth="2"
            style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.18))" }}
          />
        )}

        {/* Centered percentage */}
        <text
          x="100"
          y="74"
          textAnchor="middle"
          fill="var(--color-forest-deep, #07352c)"
          style={{
            fontFamily: "var(--font-serif, serif)",
            fontSize: "2rem",
            fontWeight: 700,
          }}
        >
          {percent}%
        </text>

        {/* Sub-label */}
        <text
          x="100"
          y="93"
          textAnchor="middle"
          fill="var(--color-muted, #5e6c64)"
          style={{
            fontSize: "0.75rem",
            fontWeight: 600,
            textTransform: "uppercase",
            letterSpacing: "0.06em",
          }}
        >
          {label}
        </text>
      </svg>

      {/* Real numbers description: e.g. "4 of 8 active loans" */}
      <div
        style={{
          marginTop: "4px",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          fontSize: "0.8125rem",
          fontWeight: 600,
          color: "var(--color-heading, #07352c)",
        }}
      >
        <span
          style={{
            width: "8px",
            height: "8px",
            borderRadius: "50%",
            backgroundColor: severity.color,
          }}
          aria-hidden="true"
        />
        <span>
          <b>{value}</b> of <b>{total}</b> active loans
        </span>
      </div>
    </div>
  );
}
export default RadialGauge;
