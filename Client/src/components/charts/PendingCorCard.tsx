import { useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, Clock, FileCheck } from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import { useCountUp } from "@/hooks/useCountUp";
import type { CorQueueSummary } from "@/types";
import { formatDate } from "@/utils/formatDate";
import { CHART_COLORS } from "./tokens";
import { ChartEmpty } from "./ChartEmpty";
import { ChartError } from "./ChartError";
import { ChartSkeleton } from "./ChartSkeleton";
import "./charts.css";

export interface PendingCorCardProps {
  summary?: CorQueueSummary | null;
  fallbackPending?: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  className?: string;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatShortDay(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m >= 0 && m < 12 && Number.isFinite(d)) return `${SHORT_MONTHS[m]} ${d}`;
  return isoDate.slice(5);
}

function formatOldestWaiting(days: number | null | undefined, pending: number): string {
  if (pending === 0 || days == null) return "Oldest waiting: None";
  if (days === 0) return "Oldest waiting: Today";
  if (days === 1) return "Oldest waiting: 1 day";
  return `Oldest waiting: ${days} days`;
}

/**
 * Shared Pending COR summary card used on both Admin and Librarian dashboards.
 * Displays big pending count, Pending/Approved/Rejected donut, 7-day submissions mini bars,
 * oldest waiting age, and "Review now" CTA.
 */
export function PendingCorCard({
  summary,
  fallbackPending = 0,
  loading = false,
  error = null,
  onRetry,
  className = "",
}: PendingCorCardProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);

  const pending = Math.max(0, summary?.pending ?? fallbackPending);
  const approved = Math.max(0, summary?.approved ?? 0);
  const rejected = Math.max(0, summary?.rejected ?? 0);
  const totalStatuses = pending + approved + rejected;
  const days = summary?.submissionsLast7Days ?? [];
  const total7d = days.reduce((sum, d) => sum + Math.max(0, d.count), 0);
  const maxDayCount = Math.max(1, ...days.map((d) => Math.max(0, d.count)));

  const { value: animatedPending, ref: countRef } = useCountUp<HTMLSpanElement>(pending, 800);

  if (loading && !summary) {
    return (
      <article className={`admin-attention-card admin-attention-card--lead cor-card ${className}`.trim()}>
        <ChartSkeleton height={220} />
      </article>
    );
  }

  if (error && !summary) {
    return (
      <article className={`admin-attention-card admin-attention-card--lead cor-card ${className}`.trim()}>
        <ChartError message={error} onRetry={onRetry} />
      </article>
    );
  }

  const slices = [
    { key: "pending", label: "Pending", count: pending, color: CHART_COLORS.amber },
    { key: "approved", label: "Approved", count: approved, color: CHART_COLORS.green },
    { key: "rejected", label: "Rejected", count: rejected, color: CHART_COLORS.brick },
  ];

  // Compact donut geometry
  const radius = 32;
  const strokeWidth = 10;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const positiveSlices = slices.filter((s) => s.count > 0);
  const donutSegments = positiveSlices.map((s) => {
    const segLen = (s.count / totalStatuses) * circumference;
    const gap = positiveSlices.length > 1 ? Math.min(2.5, segLen * 0.12) : 0;
    const length = Math.max(1, segLen - gap);
    const currentOffset = offset;
    offset += segLen;
    return {
      ...s,
      pct: Math.round((s.count / totalStatuses) * 100),
      dashArray: `${length} ${circumference - length}`,
      dashOffset: -currentOffset,
    };
  });

  const activeSlice = hoveredSlice
    ? donutSegments.find((s) => s.key === hoveredSlice) ?? null
    : null;
  const activeDay = hoveredDay !== null && days[hoveredDay] ? days[hoveredDay] : null;

  return (
    <article className={`admin-attention-card admin-attention-card--lead cor-card ${className}`.trim()}>
      <div className="admin-attention-card__head">
        <span className="admin-attention-card__label">
          <FileCheck size={15} aria-hidden="true" />
          <span>Pending COR</span>
        </span>
        <span
          className={`admin-attention-card__pill ${
            pending > 0 ? "admin-attention-card__pill--urgent" : "admin-attention-card__pill--ok"
          }`}
        >
          {pending > 0 ? `${pending} waiting` : "All clear"}
        </span>
      </div>

      {/* Big pending count + oldest waiting */}
      <div className="cor-card__headline">
        <strong className="admin-attention-card__value">
          <span ref={countRef}>{Math.round(animatedPending).toLocaleString()}</span>
        </strong>
        <span className="cor-card__oldest">
          <Clock size={13} aria-hidden="true" />
          <span>{formatOldestWaiting(summary?.oldestWaitingDays, pending)}</span>
        </span>
      </div>

      {/* Status Donut (Pending / Approved / Rejected) */}
      <div className="cor-card__donut-row">
        {totalStatuses === 0 ? (
          <ChartEmpty message="No COR submissions recorded yet." icon={FileCheck} />
        ) : (
          <>
            <div className="cor-card__donut-wrap">
              <svg
                viewBox="0 0 84 84"
                width={84}
                height={84}
                className="cor-card__donut-svg"
                role="img"
                aria-label={`COR statuses: Pending ${pending}, Approved ${approved}, Rejected ${rejected}.`}
              >
                <circle
                  cx="42"
                  cy="42"
                  r={radius}
                  fill="none"
                  stroke="var(--color-line-soft, #e7e5d8)"
                  strokeWidth={strokeWidth}
                />
                {donutSegments.map((seg, idx) => {
                  const isActive = hoveredSlice === seg.key;
                  const isDim = hoveredSlice !== null && hoveredSlice !== seg.key;
                  return (
                    <motion.circle
                      key={seg.key}
                      cx="42"
                      cy="42"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isActive ? strokeWidth + 2.5 : strokeWidth}
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      opacity={isDim ? 0.35 : 1}
                      tabIndex={0}
                      role="button"
                      aria-label={`${seg.label}: ${seg.count} (${seg.pct}%)`}
                      onPointerEnter={() => setHoveredSlice(seg.key)}
                      onPointerLeave={() => setHoveredSlice(null)}
                      onFocus={() => setHoveredSlice(seg.key)}
                      onBlur={() => setHoveredSlice(null)}
                      initial={reducedMotion ? false : { strokeDashoffset: -circumference * 1.15 }}
                      animate={{ strokeDashoffset: seg.dashOffset }}
                      transition={{
                        duration: reducedMotion ? 0 : 0.6,
                        delay: reducedMotion ? 0 : idx * 0.05,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    />
                  );
                })}
              </svg>
              <div className="cor-card__donut-center" aria-live="polite">
                <strong>{activeSlice ? `${activeSlice.pct}%` : totalStatuses.toLocaleString()}</strong>
                <span>{activeSlice ? activeSlice.label : "total"}</span>
              </div>
            </div>

            <ul className="cor-card__legend" aria-label="COR status breakdown">
              {slices.map((s) => (
                <li
                  key={s.key}
                  className={hoveredSlice === s.key ? "is-active" : undefined}
                  onPointerEnter={() => setHoveredSlice(s.key)}
                  onPointerLeave={() => setHoveredSlice(null)}
                >
                  <span className="cor-card__dot" style={{ backgroundColor: s.color }} aria-hidden="true" />
                  <span className="cor-card__legend-label">{s.label}</span>
                  <strong className="cor-card__legend-val">{s.count.toLocaleString()}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* Mini 7-day submissions bar chart */}
      <div className="cor-card__bars-block">
        <div className="cor-card__bars-head">
          <span className="cor-card__bars-title">Submissions (7 days)</span>
          <span className="cor-card__bars-tip" role="status">
            {activeDay
              ? `${formatShortDay(activeDay.date)}: ${activeDay.count}`
              : `${total7d.toLocaleString()} total`}
          </span>
        </div>

        {days.length === 0 || total7d === 0 ? (
          <p className="cor-card__bars-empty">No new COR submissions in the last 7 days.</p>
        ) : (
          <div className="cor-card__bars" role="group" aria-label="COR submissions in the last 7 days">
            {days.map((day, idx) => {
              const count = Math.max(0, day.count);
              const pct = count === 0 ? 6 : Math.max(14, Math.round((count / maxDayCount) * 100));
              const isHovered = hoveredDay === idx;
              return (
                <button
                  key={day.date}
                  type="button"
                  className={`cor-card__bar-col${isHovered ? " is-active" : ""}${count === 0 ? " is-zero" : ""}`}
                  aria-label={`${formatDate(day.date)}: ${count} COR ${count === 1 ? "submission" : "submissions"}`}
                  title={`${formatShortDay(day.date)}: ${count}`}
                  onPointerEnter={() => setHoveredDay(idx)}
                  onPointerLeave={() => setHoveredDay(null)}
                  onFocus={() => setHoveredDay(idx)}
                  onBlur={() => setHoveredDay(null)}
                >
                  <span className="cor-card__bar-track" aria-hidden="true">
                    <motion.span
                      className="cor-card__bar-fill"
                      style={{ height: `${pct}%`, transformOrigin: "bottom" }}
                      initial={reducedMotion ? false : { scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{
                        duration: reducedMotion ? 0 : 0.45,
                        delay: reducedMotion ? 0 : idx * 0.04,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="admin-attention-card__footer">
        <Link to={ROUTES.staff.corReview} className="admin-attention-card__cta">
          <span>Review now</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

export default PendingCorCard;
