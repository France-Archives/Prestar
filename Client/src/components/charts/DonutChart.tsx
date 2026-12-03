import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { STATUS_COLORS } from "./tokens";
import { ChartLegend, type LegendItem } from "./ChartLegend";
import { ChartEmpty } from "./ChartEmpty";
import "./charts.css";

export interface DonutChartProps {
  counts: Record<string, number> | null;
  caption?: string;
  className?: string;
}

const STATUS_TARGET_ROUTES: Record<string, string> = {
  AVAILABLE: "/staff/books",
  BORROWED: "/staff/returns",
  RESERVED: "/staff/requests?tab=release",
  MAINTENANCE: "/staff/books?tab=maintenance",
  IN_REPAIR: "/staff/books?tab=maintenance",
  LOST: "/staff/books?tab=maintenance",
  DAMAGED: "/staff/books?tab=maintenance",
  WITHDRAWN: "/staff/books?tab=maintenance",
};

export function DonutChart({
  counts,
  caption = "total copies",
  className = "",
}: DonutChartProps) {
  const navigate = useNavigate();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();

  if (!counts || Object.keys(counts).length === 0) {
    return <ChartEmpty message="No copy status records found." />;
  }

  // Define canonical status order
  const canonicalOrder = [
    "AVAILABLE",
    "BORROWED",
    "RESERVED",
    "MAINTENANCE",
    "LOST",
    "DAMAGED",
    "WITHDRAWN",
  ];

  const allItems = canonicalOrder.map((key) => {
    const info = STATUS_COLORS[key] ?? {
      color: "var(--color-muted, #5e6c64)",
      label: key.toLowerCase(),
      tone: "muted",
    };
    const count = counts[key] ?? counts[key.replace("_", " ")] ?? 0;
    return {
      key,
      label: info.label,
      color: info.color,
      count,
      route: STATUS_TARGET_ROUTES[key] ?? "/staff/books",
    };
  });

  const total = allItems.reduce((acc, item) => acc + item.count, 0);

  if (total === 0) {
    return <ChartEmpty message="Zero copies recorded across all statuses." />;
  }

  const positiveItems = allItems.filter((item) => item.count > 0);

  // SVG Donut geometry
  const size = 160;
  const radius = 60;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;

  // Compute stroke segments
  let cumulativeOffset = 0;
  const segments = positiveItems.map((item) => {
    const ratio = item.count / total;
    const strokeDash = ratio * circumference;
    const gap = positiveItems.length > 1 ? Math.min(3, strokeDash * 0.1) : 0;
    const length = Math.max(1, strokeDash - gap);
    const offset = cumulativeOffset;
    cumulativeOffset += strokeDash;
    return {
      ...item,
      dashArray: `${length} ${circumference - length}`,
      dashOffset: -offset,
    };
  });

  const handleSelectStatus = (key: string) => {
    const target = STATUS_TARGET_ROUTES[key];
    if (target) {
      navigate(target);
    }
  };

  const legendItems: LegendItem[] = allItems.map((item) => ({
    key: item.key,
    label: item.label,
    color: item.color,
    count: item.count,
    dimmed: item.count === 0 || (hoveredKey !== null && hoveredKey !== item.key),
    active: hoveredKey === item.key,
  }));

  return (
    <div
      className={`chart-donut ${className}`}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
      }}
    >
      <div
        style={{
          position: "relative",
          width: `${size}px`,
          height: `${size}px`,
          margin: "4px auto 8px",
        }}
      >
        <svg
          viewBox="0 0 160 160"
          width={size}
          height={size}
          style={{ transform: "rotate(-90deg)", overflow: "visible" }}
          role="img"
          aria-label={`Copies by status: ${positiveItems
            .map((item) => `${item.label} ${item.count}`)
            .join(", ")}. Total: ${total}.`}
        >
          {/* Base track */}
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="var(--color-line-soft, #e7e5d8)"
            strokeWidth={strokeWidth}
          />

          {/* Slices */}
          {segments.map((seg, idx) => {
            const isHovered = hoveredKey === seg.key;
            const isAnyHovered = hoveredKey !== null;
            return (
              <motion.circle
                key={seg.key}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={seg.dashArray}
                strokeDashoffset={seg.dashOffset}
                opacity={isAnyHovered && !isHovered ? 0.35 : 1}
                cursor="pointer"
                tabIndex={0}
                role="button"
                aria-label={`${seg.label}: ${seg.count} copies. Click to inspect.`}
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onFocus={() => setHoveredKey(seg.key)}
                onBlur={() => setHoveredKey(null)}
                onClick={() => handleSelectStatus(seg.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelectStatus(seg.key);
                  }
                }}
                initial={
                  reducedMotion
                    ? false
                    : { strokeDashoffset: -circumference * 1.5 }
                }
                animate={{ strokeDashoffset: seg.dashOffset }}
                transition={{
                  duration: reducedMotion ? 0 : 0.7,
                  delay: reducedMotion ? 0 : idx * 0.05,
                  ease: "easeOut",
                }}
                style={{
                  transition: "stroke-width 180ms ease, opacity 180ms ease",
                }}
              />
            );
          })}
        </svg>

        {/* Center label */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
            textAlign: "center",
          }}
        >
          <strong
            style={{
              fontFamily: "var(--font-serif, serif)",
              fontSize: "1.65rem",
              fontWeight: 700,
              color: "var(--color-forest-deep, #07352c)",
              lineHeight: 1,
            }}
          >
            {total.toLocaleString()}
          </strong>
          <span
            style={{
              fontSize: "0.6875rem",
              fontWeight: 600,
              color: "var(--color-muted, #5e6c64)",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              marginTop: "3px",
            }}
          >
            {caption}
          </span>
        </div>
      </div>

      {/* Interactive Legend with click navigation */}
      <ChartLegend
        items={legendItems}
        onHover={setHoveredKey}
        onClick={handleSelectStatus}
        className="chart-donut__legend"
      />
    </div>
  );
}
export default DonutChart;
