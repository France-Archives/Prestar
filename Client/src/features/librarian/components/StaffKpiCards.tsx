import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  ClipboardCheck,
  PackageCheck,
} from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import { CHART_COLORS } from "@/components/charts";
import { useCountUp } from "@/hooks/useCountUp";
import type { StaffDashboardAnalytics } from "@/types";

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDay(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (m >= 0 && m < 12 && Number.isFinite(d)) return `${SHORT_MONTHS[m]} ${d}`;
  return iso.slice(5);
}

function CountInt({ value }: { value: number }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(Math.max(0, value), 800);
  return <span ref={ref}>{Math.round(shown).toLocaleString()}</span>;
}

/** Builds an SVG pie wedge path for a slice starting at startAngle and ending at endAngle (in radians). */
function pieSlicePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

interface StaffKpiCardsProps {
  data: StaffDashboardAnalytics;
}

/**
 * 4 top KPI chart cards for the Librarian dashboard:
 * 1) Pending requests — 7-day bar chart
 * 2) Books to release — pickup deadline pie chart (today / 1-2 days / 3+ days)
 * 3) Active loans — 7-day area/line chart + overdue badge
 * 4) Waiting reservations — top 3 most waited books horizontal bar chart
 */
export default function StaffKpiCards({ data }: StaffKpiCardsProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const areaGradId = useId();
  const [hoveredReqIdx, setHoveredReqIdx] = useState<number | null>(null);
  const [hoveredPieKey, setHoveredPieKey] = useState<string | null>(null);
  const [hoveredLoanIdx, setHoveredLoanIdx] = useState<number | null>(null);
  const [hoveredWaitKey, setHoveredWaitKey] = useState<string | null>(null);

  const { queues } = data;
  const requests7d = data.requestsLast7Days ?? [];
  const totalReq7d = requests7d.reduce((s, d) => s + Math.max(0, d.count), 0);
  const maxReq = Math.max(1, ...requests7d.map((d) => Math.max(0, d.count)));
  const activeReqDay = hoveredReqIdx !== null ? requests7d[hoveredReqIdx] ?? null : null;

  const deadline = data.releaseByDeadline ?? { today: 0, soon: 0, later: 0 };
  const pieBuckets = [
    { key: "today", label: "Today", count: Math.max(0, deadline.today), color: CHART_COLORS.brick },
    { key: "soon", label: "1–2 days", count: Math.max(0, deadline.soon), color: CHART_COLORS.amber },
    { key: "later", label: "3+ days", count: Math.max(0, deadline.later), color: CHART_COLORS.green },
  ];
  const pieTotal = pieBuckets.reduce((s, b) => s + b.count, 0);
  const positivePie = pieBuckets.filter((b) => b.count > 0);
  let angle = -Math.PI / 2;
  const pieSlices = positivePie.map((b) => {
    const span = (b.count / pieTotal) * Math.PI * 2;
    const start = angle;
    const end = angle + span;
    angle = end;
    return {
      ...b,
      pct: Math.round((b.count / pieTotal) * 100),
      fullCircle: positivePie.length === 1,
      path: pieSlicePath(34, 34, 30, start, end),
    };
  });
  const activePie = hoveredPieKey ? pieSlices.find((s) => s.key === hoveredPieKey) ?? null : null;

  const loans7d = data.activeLoansLast7Days ?? [];
  const maxLoan = Math.max(0, ...loans7d.map((d) => Math.max(0, d.count)));
  const hasLoanSeries = loans7d.length > 0 && maxLoan > 0;
  const activeLoanDay = hoveredLoanIdx !== null ? loans7d[hoveredLoanIdx] ?? null : null;
  const chartW = 196;
  const chartH = 58;
  const padX = 6;
  const padY = 8;
  const loanPts = loans7d.map((d, i) => {
    const x = loans7d.length > 1 ? padX + (i / (loans7d.length - 1)) * (chartW - padX * 2) : chartW / 2;
    const y = chartH - padY - (Math.max(0, d.count) / Math.max(1, maxLoan)) * (chartH - padY * 2);
    return { x, y, date: d.date, count: Math.max(0, d.count) };
  });
  const linePath = loanPts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaPath = loanPts.length > 0
    ? `${linePath} L ${loanPts[loanPts.length - 1].x.toFixed(1)} ${(chartH - padY).toFixed(1)} L ${loanPts[0].x.toFixed(1)} ${(chartH - padY).toFixed(1)} Z`
    : "";

  const waitedBooks = data.topWaitedBooks ?? [];
  const maxWaited = Math.max(1, ...waitedBooks.map((b) => Math.max(0, b.count)));
  const activeWaited = hoveredWaitKey ? waitedBooks.find((b) => b.bookId === hoveredWaitKey) ?? null : null;

  return (
    <section className="staff-kpi-grid" aria-label="Circulation queue overview">
      {/* 1. Pending requests — 7-day bar chart */}
      <Link to={ROUTES.staff.requests} className="staff-kpi-card">
        <div className="staff-kpi-card__head">
          <span className="staff-kpi-card__label">
            <span className="staff-kpi-card__icon" aria-hidden="true">
              <ClipboardCheck size={16} strokeWidth={1.9} />
            </span>
            <span>Pending requests</span>
          </span>
        </div>

        <div className="staff-kpi-card__num-row">
          <strong className="staff-kpi-card__value">
            <CountInt value={queues.pendingRequests} />
          </strong>
          <span className="staff-kpi-card__tip">
            {activeReqDay ? `${shortDay(activeReqDay.date)}: ${activeReqDay.count}` : `${totalReq7d} in 7d`}
          </span>
        </div>

        <div className="staff-kpi-chart">
          {totalReq7d === 0 ? (
            <div className="staff-kpi-empty" aria-label="No requests this week">
              <div className="staff-kpi-empty__bars" aria-hidden="true">
                {[38, 62, 46, 74, 52, 66, 40].map((h, idx) => (
                  <span key={idx} style={{ height: `${h}%` }} />
                ))}
              </div>
              <span className="staff-kpi-empty__msg">No requests this week</span>
            </div>
          ) : (
            <div className="staff-kpi-bars" aria-label="Requests received over the last 7 days">
              {requests7d.map((day, idx) => {
                const count = Math.max(0, day.count);
                const pct = count === 0 ? 8 : Math.max(18, Math.round((count / maxReq) * 100));
                return (
                  <span
                    key={day.date}
                    className={`staff-kpi-bars__col${hoveredReqIdx === idx ? " is-active" : ""}${count === 0 ? " is-zero" : ""}`}
                    title={`${shortDay(day.date)}: ${count} ${count === 1 ? "request" : "requests"}`}
                    onPointerEnter={() => setHoveredReqIdx(idx)}
                    onPointerLeave={() => setHoveredReqIdx(null)}
                  >
                    <span className="staff-kpi-bars__track">
                      <motion.span
                        className="staff-kpi-bars__fill"
                        style={{ height: `${pct}%`, transformOrigin: "bottom" }}
                        initial={reducedMotion ? false : { scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ duration: reducedMotion ? 0 : 0.45, delay: reducedMotion ? 0 : idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                      />
                    </span>
                  </span>
                );
              })}
            </div>
          )}
          <span className="staff-kpi-chart__caption">Requests received · last 7 days</span>
        </div>

        <span className="staff-kpi-card__foot">
          <span>Review requests</span>
          <ArrowRight size={13} aria-hidden="true" />
        </span>
      </Link>

      {/* 2. Books to release — pickup deadline pie chart */}
      <Link to={`${ROUTES.staff.requests}?tab=release`} className="staff-kpi-card">
        <div className="staff-kpi-card__head">
          <span className="staff-kpi-card__label">
            <span className="staff-kpi-card__icon" aria-hidden="true">
              <PackageCheck size={16} strokeWidth={1.9} />
            </span>
            <span>Books to release</span>
          </span>
        </div>

        <div className="staff-kpi-card__num-row">
          <strong className="staff-kpi-card__value">
            <CountInt value={queues.booksToRelease} />
          </strong>
          <span className="staff-kpi-card__tip">
            {activePie ? `${activePie.label}: ${activePie.count} (${activePie.pct}%)` : "By pickup deadline"}
          </span>
        </div>

        <div className="staff-kpi-chart">
          {pieTotal === 0 ? (
            <div className="staff-kpi-empty staff-kpi-empty--pie" aria-label="No books waiting for pickup">
              <svg width="56" height="56" viewBox="0 0 68 68" className="staff-kpi-empty__pie" aria-hidden="true">
                <circle cx="34" cy="34" r="28" fill="var(--color-line-soft)" opacity="0.55" />
                <path d="M 34 34 L 34 6 A 28 28 0 0 1 60 44 Z" fill="var(--color-line)" opacity="0.55" />
              </svg>
              <span className="staff-kpi-empty__msg">No pickups waiting</span>
            </div>
          ) : (
            <div className="staff-kpi-pie-row">
              <motion.svg
                width="68"
                height="68"
                viewBox="0 0 68 68"
                className="staff-kpi-pie-svg"
                role="img"
                aria-label={`Pickup deadlines: Today ${deadline.today}, 1 to 2 days ${deadline.soon}, 3 or more days ${deadline.later}`}
                initial={reducedMotion ? false : { opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: reducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
              >
                {pieSlices.map((slice) => {
                  const isDim = hoveredPieKey !== null && hoveredPieKey !== slice.key;
                  return slice.fullCircle ? (
                    <circle
                      key={slice.key}
                      cx="34"
                      cy="34"
                      r="30"
                      fill={slice.color}
                      opacity={isDim ? 0.4 : 1}
                      onPointerEnter={() => setHoveredPieKey(slice.key)}
                      onPointerLeave={() => setHoveredPieKey(null)}
                    >
                      <title>{`${slice.label}: ${slice.count} (${slice.pct}%)`}</title>
                    </circle>
                  ) : (
                    <path
                      key={slice.key}
                      d={slice.path}
                      fill={slice.color}
                      stroke="var(--color-paper)"
                      strokeWidth="1.5"
                      opacity={isDim ? 0.4 : 1}
                      onPointerEnter={() => setHoveredPieKey(slice.key)}
                      onPointerLeave={() => setHoveredPieKey(null)}
                    >
                      <title>{`${slice.label}: ${slice.count} (${slice.pct}%)`}</title>
                    </path>
                  );
                })}
              </motion.svg>
              <ul className="staff-kpi-pie-legend" aria-label="Pickup deadline breakdown">
                {pieBuckets.map((b) => (
                  <li
                    key={b.key}
                    className={hoveredPieKey === b.key ? "is-active" : undefined}
                    onPointerEnter={() => setHoveredPieKey(b.key)}
                    onPointerLeave={() => setHoveredPieKey(null)}
                  >
                    <span className="staff-kpi-dot" style={{ backgroundColor: b.color }} aria-hidden="true" />
                    <span className="staff-kpi-pie-legend__name">{b.label}</span>
                    <strong>{b.count}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <span className="staff-kpi-chart__caption">Deadline · today / 1–2d / 3+d</span>
        </div>

        <span className="staff-kpi-card__foot">
          <span>Open release queue</span>
          <ArrowRight size={13} aria-hidden="true" />
        </span>
      </Link>

      {/* 3. Active loans — 7-day area/line chart + overdue badge */}
      <Link to={ROUTES.staff.returns} className="staff-kpi-card">
        <div className="staff-kpi-card__head">
          <span className="staff-kpi-card__label">
            <span className="staff-kpi-card__icon" aria-hidden="true">
              <BookOpenCheck size={16} strokeWidth={1.9} />
            </span>
            <span>Active loans</span>
          </span>
          <span
            className={`admin-attention-card__pill ${
              queues.overdueLoans > 0
                ? "admin-attention-card__pill--urgent"
                : "admin-attention-card__pill--ok"
            }`}
          >
            {queues.overdueLoans} overdue
          </span>
        </div>

        <div className="staff-kpi-card__num-row">
          <strong className="staff-kpi-card__value">
            <CountInt value={queues.activeLoans} />
          </strong>
          <span className="staff-kpi-card__tip">
            {activeLoanDay ? `${shortDay(activeLoanDay.date)}: ${activeLoanDay.count} active` : "Last 7 days"}
          </span>
        </div>

        <div className="staff-kpi-chart">
          {!hasLoanSeries ? (
            <div className="staff-kpi-empty" aria-label="No active loans this week">
              <svg viewBox="0 0 196 50" className="staff-kpi-empty__line" aria-hidden="true">
                <path
                  d="M 6 38 Q 52 24 98 30 T 190 22"
                  fill="none"
                  stroke="var(--color-line)"
                  strokeWidth="2"
                  strokeDasharray="4 4"
                />
              </svg>
              <span className="staff-kpi-empty__msg">No active loans this week</span>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="staff-kpi-area-svg"
              role="img"
              aria-label={`Active loans over the last 7 days, peak ${maxLoan}`}
            >
              <defs>
                <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART_COLORS.forest} stopOpacity="0.24" />
                  <stop offset="100%" stopColor={CHART_COLORS.forest} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <motion.path
                d={areaPath}
                fill={`url(#${areaGradId})`}
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: reducedMotion ? 0 : 0.5 }}
              />
              <motion.path
                d={linePath}
                fill="none"
                stroke={CHART_COLORS.forest}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reducedMotion ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: reducedMotion ? 0 : 0.65, ease: [0.16, 1, 0.3, 1] }}
              />
              {loanPts.map((pt, idx) => (
                <g
                  key={pt.date}
                  onPointerEnter={() => setHoveredLoanIdx(idx)}
                  onPointerLeave={() => setHoveredLoanIdx(null)}
                >
                  <circle cx={pt.x} cy={pt.y} r="10" fill="transparent" />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredLoanIdx === idx ? 4 : 2.5}
                    fill={hoveredLoanIdx === idx ? CHART_COLORS.amber : CHART_COLORS.forest}
                    stroke="var(--color-paper)"
                    strokeWidth="1.5"
                  >
                    <title>{`${shortDay(pt.date)}: ${pt.count} active`}</title>
                  </circle>
                </g>
              ))}
            </svg>
          )}
          <span className="staff-kpi-chart__caption">Active loans · 7-day trend</span>
        </div>

        <span className="staff-kpi-card__foot">
          <span>Manage returns</span>
          <ArrowRight size={13} aria-hidden="true" />
        </span>
      </Link>

      {/* 4. Waiting reservations — top 3 most waited books horizontal bar chart */}
      <Link to={`${ROUTES.staff.returns}?tab=waiting`} className="staff-kpi-card">
        <div className="staff-kpi-card__head">
          <span className="staff-kpi-card__label">
            <span className="staff-kpi-card__icon" aria-hidden="true">
              <CalendarClock size={16} strokeWidth={1.9} />
            </span>
            <span>Waiting reservations</span>
          </span>
        </div>

        <div className="staff-kpi-card__num-row">
          <strong className="staff-kpi-card__value">
            <CountInt value={queues.waitingReservations} />
          </strong>
          <span className="staff-kpi-card__tip">
            {activeWaited ? `${activeWaited.count} waiting` : "Top waited titles"}
          </span>
        </div>

        <div className="staff-kpi-chart">
          {waitedBooks.length === 0 ? (
            <div className="staff-kpi-empty" aria-label="No waiting reservations">
              <div className="staff-kpi-empty__hbars" aria-hidden="true">
                <span style={{ width: "82%" }} />
                <span style={{ width: "58%" }} />
                <span style={{ width: "36%" }} />
              </div>
              <span className="staff-kpi-empty__msg">No waiting reservations</span>
            </div>
          ) : (
            <ul className="staff-kpi-hbars" aria-label="Top 3 most waited books">
              {waitedBooks.map((book, idx) => {
                const widthPct = Math.max(12, Math.round((book.count / maxWaited) * 100));
                return (
                  <li
                    key={book.bookId}
                    className={hoveredWaitKey === book.bookId ? "is-active" : undefined}
                    title={`${book.title}: ${book.count} waiting`}
                    onPointerEnter={() => setHoveredWaitKey(book.bookId)}
                    onPointerLeave={() => setHoveredWaitKey(null)}
                  >
                    <div className="staff-kpi-hbars__head">
                      <span className="staff-kpi-hbars__title">{book.title}</span>
                      <strong>{book.count}</strong>
                    </div>
                    <span className="staff-kpi-hbars__track" aria-hidden="true">
                      <motion.span
                        className="staff-kpi-hbars__fill"
                        style={{ width: `${widthPct}%`, transformOrigin: "left" }}
                        initial={reducedMotion ? false : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: reducedMotion ? 0 : 0.45, delay: reducedMotion ? 0 : idx * 0.05, ease: [0.16, 1, 0.3, 1] }}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <span className="staff-kpi-chart__caption">Top 3 most waited books</span>
        </div>

        <span className="staff-kpi-card__foot">
          <span>View waitlist</span>
          <ArrowRight size={13} aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}
