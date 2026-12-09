import { useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { STATUS_COLORS } from "./tokens";
import { ChartEmpty } from "./ChartEmpty";
import "./charts.css";

export interface DonutChartItem {
  key: string;
  label: string;
  color: string;
  count: number;
  route: string;
}

export interface DonutChartProps {
  counts?: Record<string, number> | null;
  items?: DonutChartItem[] | null;
  caption?: string;
  unitLabel?: string;
  emptyMessage?: string;
  ariaLabel?: string;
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

const CANONICAL_ORDER = [
  "AVAILABLE",
  "BORROWED",
  "RESERVED",
  "MAINTENANCE",
  "LOST",
  "DAMAGED",
  "WITHDRAWN",
];

export function DonutChart({
  counts = null,
  items = null,
  caption = "total copies",
  unitLabel = "copies",
  emptyMessage = "Zero copies recorded across all statuses.",
  ariaLabel = "Copies by status",
  className = "",
}: DonutChartProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const reducedMotion = Boolean(useReducedMotion());

  const allItems: DonutChartItem[] = items
    ? items.map((item) => ({ ...item, count: Math.max(0, item.count) }))
    : counts && Object.keys(counts).length > 0
      ? CANONICAL_ORDER.map((key) => {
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
        })
      : [];

  if (allItems.length === 0) {
    return <ChartEmpty message={emptyMessage} />;
  }

  const total = allItems.reduce((acc, item) => acc + item.count, 0);

  if (total === 0) {
    return <ChartEmpty message={emptyMessage} />;
  }

  const positiveItems = allItems.filter((item) => item.count > 0);
  const activeKey = selectedKey ?? hoveredKey;
  const activeItem = activeKey ? allItems.find((item) => item.key === activeKey) ?? null : null;
  const activePct = activeItem ? Math.round((activeItem.count / total) * 100) : 100;

  // SVG Donut geometry
  const size = 176;
  const radius = 66;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;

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

  const toggleSelect = (key: string) => {
    setSelectedKey((prev) => (prev === key ? null : key));
  };

  const resetSelection = () => {
    setSelectedKey(null);
    setHoveredKey(null);
  };

  const handleContainerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && (selectedKey !== null || hoveredKey !== null)) {
      e.preventDefault();
      resetSelection();
    }
  };

  return (
    <div
      className={`chart-donut ${className}`}
      onKeyDown={handleContainerKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget && selectedKey !== null) {
          resetSelection();
        }
      }}
    >
      <div className="chart-donut__stage">
        <svg
          viewBox="0 0 176 176"
          width={size}
          height={size}
          className="chart-donut__svg"
          role="img"
          aria-label={`${ariaLabel}: ${positiveItems
            .map((item) => `${item.label} ${item.count}`)
            .join(", ")}. Total: ${total}.`}
          onClick={(e) => {
            if (e.target === e.currentTarget && selectedKey !== null) {
              resetSelection();
            }
          }}
        >
          <circle
            cx="88"
            cy="88"
            r={radius}
            fill="none"
            stroke="var(--color-line-soft, #e7e5d8)"
            strokeWidth={strokeWidth}
          />

          {segments.map((seg, idx) => {
            const isHighlighted = activeKey === seg.key;
            const isDimmed = activeKey !== null && activeKey !== seg.key;
            return (
              <motion.circle
                key={seg.key}
                cx="88"
                cy="88"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={seg.dashArray}
                strokeDashoffset={seg.dashOffset}
                opacity={isDimmed ? 0.3 : 1}
                cursor="pointer"
                tabIndex={0}
                role="button"
                aria-pressed={selectedKey === seg.key}
                aria-label={`${seg.label}: ${seg.count} ${unitLabel} (${Math.round((seg.count / total) * 100)}%). Press Enter to highlight.`}
                onPointerEnter={() => setHoveredKey(seg.key)}
                onPointerLeave={() => setHoveredKey(null)}
                onFocus={() => setHoveredKey(seg.key)}
                onBlur={() => setHoveredKey(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSelect(seg.key);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleSelect(seg.key);
                  }
                }}
                initial={reducedMotion ? false : { strokeDashoffset: -circumference * 1.25 }}
                animate={{ strokeDashoffset: seg.dashOffset }}
                transition={{
                  duration: reducedMotion ? 0 : 0.65,
                  delay: reducedMotion ? 0 : idx * 0.04,
                  ease: [0.16, 1, 0.3, 1],
                }}
                style={{
                  transition: reducedMotion ? "none" : "stroke-width 180ms ease, opacity 180ms ease",
                }}
              />
            );
          })}
        </svg>

        {/* Interactive center readout — click/tap resets selection */}
        <button
          type="button"
          className="chart-donut__center"
          onClick={resetSelection}
          aria-label={
            activeItem
              ? `${activeItem.label}: ${activeItem.count} ${unitLabel}, ${activePct}%. Activate to show all.`
              : `${total} ${caption}`
          }
          title={selectedKey ? "Reset selection" : undefined}
        >
          <strong className="chart-donut__center-val">
            {activeItem ? activeItem.count.toLocaleString() : total.toLocaleString()}
          </strong>
          <span className="chart-donut__center-label">
            {activeItem ? `${activePct}% ${activeItem.label}` : caption}
          </span>
        </button>
      </div>

      {/* Always-reserved selection bar so tapping a slice never changes card height */}
      <div className="chart-donut__selection-bar" role="status">
        {selectedKey && activeItem ? (
          <>
            <Link to={activeItem.route} className="chart-donut__inspect-link">
              <span>Open {activeItem.label.toLowerCase()}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <button
              type="button"
              className="chart-donut__reset-btn"
              onClick={resetSelection}
            >
              Reset
            </button>
          </>
        ) : (
          <span className="chart-donut__hint">Tap a slice or status to inspect its share.</span>
        )}
      </div>

      {/* Interactive Legend (44px touch targets) */}
      <ul className="chart-donut__legend-grid" aria-label={`${ariaLabel} breakdown`}>
        {allItems.map((item) => {
          const isSelected = selectedKey === item.key;
          const isDimmed = item.count === 0 || (activeKey !== null && activeKey !== item.key);
          const pct = Math.round((item.count / total) * 100);
          return (
            <li key={item.key}>
              <button
                type="button"
                className={`chart-donut__legend-btn${isSelected ? " is-selected" : ""}${isDimmed ? " is-dimmed" : ""}`}
                onClick={() => toggleSelect(item.key)}
                onPointerEnter={() => setHoveredKey(item.key)}
                onPointerLeave={() => setHoveredKey(null)}
                onFocus={() => setHoveredKey(item.key)}
                onBlur={() => setHoveredKey(null)}
                aria-pressed={isSelected}
              >
                <span
                  className="chart-legend__dot"
                  style={{ backgroundColor: item.color }}
                  aria-hidden="true"
                />
                <span className="chart-donut__legend-name">{item.label}</span>
                <span className="chart-donut__legend-count">
                  {item.count.toLocaleString()}
                  <span className="chart-donut__legend-pct"> ({pct}%)</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
export default DonutChart;
