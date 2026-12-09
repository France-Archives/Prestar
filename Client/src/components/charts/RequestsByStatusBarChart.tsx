import { useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CHART_COLORS } from "./tokens";
import { ChartEmpty } from "./ChartEmpty";
import { ChartTooltip } from "./ChartTooltip";
import { formatDate } from "@/utils/formatDate";
import "./charts.css";

export interface DailyRequestsByStatus {
  date: string;
  pending: number;
  approved: number;
  claimed: number;
  closed: number;
}

export interface RequestsByStatusBarChartProps {
  data: DailyRequestsByStatus[] | null;
  className?: string;
}

const SERIES = [
  { key: "pending" as const, label: "Pending", color: CHART_COLORS.amber },
  { key: "approved" as const, label: "Approved", color: CHART_COLORS.forest },
  { key: "claimed" as const, label: "Claimed", color: CHART_COLORS.green },
  { key: "closed" as const, label: "Closed", color: CHART_COLORS.brick },
] as const;

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortDay(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m >= 0 && m < 12 && Number.isFinite(d)) return `${SHORT_MONTHS[m]} ${d}`;
  return isoDate.slice(5);
}

export function RequestsByStatusBarChart({ data, className = "" }: RequestsByStatusBarChartProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tipPos, setTipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  if (!data || data.length === 0) {
    return <ChartEmpty message="No borrowing requests recorded in the last 7 days." />;
  }

  const dayTotals = data.map((d) =>
    Math.max(0, d.pending) + Math.max(0, d.approved) + Math.max(0, d.claimed) + Math.max(0, d.closed),
  );
  const grandTotal = dayTotals.reduce((sum, n) => sum + n, 0);

  if (grandTotal === 0) {
    return <ChartEmpty message="No borrowing requests recorded in the last 7 days." />;
  }

  const maxDay = Math.max(1, ...dayTotals);
  const seriesTotals = SERIES.map((s) => ({
    ...s,
    total: data.reduce((sum, d) => sum + Math.max(0, d[s.key]), 0),
  }));

  const activeDay = hoveredIdx !== null ? data[hoveredIdx] ?? null : null;
  const activeTotal = hoveredIdx !== null ? dayTotals[hoveredIdx] ?? 0 : 0;

  const updateTip = (idx: number, target: HTMLElement) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const wrapRect = wrap.getBoundingClientRect();
    const colRect = target.getBoundingClientRect();
    const rawX = colRect.left - wrapRect.left + colRect.width / 2;
    const clampedX = Math.max(88, Math.min(wrapRect.width - 88, rawX));
    setTipPos({ x: clampedX, y: 12 });
    setHoveredIdx(idx);
  };

  return (
    <div
      ref={wrapRef}
      className={`req-status-chart ${className}`.trim()}
      onPointerLeave={() => setHoveredIdx(null)}
    >
      <div className="req-status-chart__legend" aria-label="Request status legend">
        {seriesTotals.map((s) => (
          <span key={s.key} className="req-status-chart__legend-item">
            <span className="chart-legend__dot" style={{ backgroundColor: s.color }} aria-hidden="true" />
            <span>{s.label}</span>
            <strong>{s.total.toLocaleString()}</strong>
          </span>
        ))}
      </div>

      <div className="req-status-chart__plot" role="img" aria-label={`Requests per day by status over ${data.length} days. Total ${grandTotal}.`}>
        <div className="req-status-chart__gridlines" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>

        <div className="req-status-chart__bars">
          {data.map((day, idx) => {
            const total = dayTotals[idx];
            const barHeightPct = total > 0 ? Math.max(6, Math.round((total / maxDay) * 100)) : 0;
            const isHovered = hoveredIdx === idx;
            return (
              <div
                key={day.date}
                className={`req-status-chart__col${isHovered ? " is-active" : ""}`}
                tabIndex={0}
                onPointerEnter={(e) => updateTip(idx, e.currentTarget)}
                onFocus={(e) => updateTip(idx, e.currentTarget)}
                onBlur={() => setHoveredIdx(null)}
                aria-label={`${formatDate(day.date)}: ${total} requests (${day.pending} pending, ${day.approved} approved, ${day.claimed} claimed, ${day.closed} closed)`}
              >
                <span className="req-status-chart__val" aria-hidden="true">
                  {total > 0 ? total : ""}
                </span>
                <div className="req-status-chart__track">
                  {total > 0 ? (
                    <motion.div
                      className="req-status-chart__stack"
                      initial={reducedMotion ? false : { height: 0 }}
                      animate={{ height: `${barHeightPct}%` }}
                      transition={{
                        duration: reducedMotion ? 0 : 0.48,
                        delay: reducedMotion ? 0 : idx * 0.04,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    >
                      {SERIES.map((s) => {
                        const count = Math.max(0, day[s.key]);
                        if (count === 0) return null;
                        return (
                          <span
                            key={s.key}
                            className="req-status-chart__seg"
                            style={{
                              flexGrow: count,
                              backgroundColor: s.color,
                            }}
                          />
                        );
                      })}
                    </motion.div>
                  ) : (
                    <span className="req-status-chart__zero" aria-hidden="true" />
                  )}
                </div>
                <span className="req-status-chart__day">{formatShortDay(day.date)}</span>
              </div>
            );
          })}
        </div>

        <ChartTooltip x={tipPos.x} y={tipPos.y} visible={activeDay !== null}>
          {activeDay && (
            <>
              <div className="chart-tooltip__title">
                {formatDate(activeDay.date)} · {activeTotal} {activeTotal === 1 ? "request" : "requests"}
              </div>
              {SERIES.map((s) => (
                <div key={s.key} className="chart-tooltip__row">
                  <span className="chart-legend__dot" style={{ backgroundColor: s.color }} aria-hidden="true" />
                  <span>{s.label}:</span>
                  <strong>{activeDay[s.key].toLocaleString()}</strong>
                </div>
              ))}
            </>
          )}
        </ChartTooltip>
      </div>
    </div>
  );
}

export default RequestsByStatusBarChart;
