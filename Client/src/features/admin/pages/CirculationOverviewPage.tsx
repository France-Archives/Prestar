import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CircleDollarSign,
  ClipboardCheck,
  Clock,
  FileCheck,
  LayoutGrid,
  PackageCheck,
  PieChart,
  RefreshCw,
  Undo2,
  Wrench,
} from "lucide-react";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useCountUp } from "@/hooks/useCountUp";
import * as reportsService from "@/services/reportsService";
import HandoverModal from "@/features/librarian/components/HandoverModal";
import RequestQueueTable from "@/features/librarian/components/RequestQueueTable";
import {
  AreaLineChart,
  CHART_COLORS,
  ChartCard,
  ChartError,
  ChartSkeleton,
  DonutChart,
  RequestsByStatusBarChart,
  getOverdueSeverity,
} from "@/components/charts";
import "@/features/admin/pages/AdminDashboardPage.css";
import "./CirculationOverviewPage.css";

const T = ROUTES.staff;
type RangeDays = 7 | 30;

function CountInt({ value }: { value: number }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(Math.max(0, value), 750);
  return <span ref={ref}>{Math.round(shown).toLocaleString()}</span>;
}

function pieSlicePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const x1 = cx + r * Math.cos(startAngle);
  const y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle);
  const y2 = cy + r * Math.sin(endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

export default function CirculationOverviewPage() {
  const reducedMotion = Boolean(useReducedMotion());
  const overview = useAsync(() => reportsService.getAdminCirculationOverview(), []);
  const [rangeDays, setRangeDays] = useState<RangeDays>(7);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [hoveredPieKey, setHoveredPieKey] = useState<string | null>(null);
  const [hoveredOfferKey, setHoveredOfferKey] = useState<string | null>(null);
  const [hoveredCorKey, setHoveredCorKey] = useState<string | null>(null);
  const [handoverRequestId, setHandoverRequestId] = useState<string | null>(null);

  const d = overview.data;

  const workloadItems = useMemo(() => {
    if (!d) return [];
    return [
      {
        key: "awaitingRelease",
        label: "Awaiting release",
        color: CHART_COLORS.forest,
        count: d.awaitingRelease,
        route: `${T.requests}?tab=release`,
      },
      {
        key: "overdueLoans",
        label: "Overdue loans",
        color: CHART_COLORS.brick,
        count: d.overdueLoans,
        route: T.returns,
      },
      {
        key: "reservationOffers",
        label: "Reservation offers",
        color: CHART_COLORS.teal,
        count: d.reservationOffers.ready,
        route: `${T.returns}?tab=waiting`,
      },
      {
        key: "pendingCor",
        label: "Pending COR",
        color: CHART_COLORS.amber,
        count: d.corSummary.pending,
        route: T.corReview,
      },
    ];
  }, [d]);

  const screenTiles = useMemo(() => {
    const c = d?.screenCounts;
    return [
      { label: "Books to release", to: `${T.requests}?tab=release`, icon: PackageCheck, count: c?.booksToRelease ?? 0 },
      { label: "Borrowing requests", to: T.requests, icon: ClipboardCheck, count: c?.borrowingRequests ?? 0 },
      { label: "Returns & loans", to: T.returns, icon: Undo2, count: c?.returnsAndLoans ?? 0 },
      { label: "Reservations queue", to: `${T.returns}?tab=waiting`, icon: CalendarClock, count: c?.reservationsQueue ?? 0 },
      { label: "Renewals", to: `${T.returns}?tab=extensions`, icon: RefreshCw, count: c?.renewals ?? 0 },
      { label: "Fines & payments", to: T.fines, icon: CircleDollarSign, count: c?.unpaidFines ?? 0 },
      { label: "Maintenance copies", to: `${T.books}?tab=maintenance`, icon: Wrench, count: c?.maintenanceCopies ?? 0 },
    ];
  }, [d]);

  // 1) Awaiting release pie by pickup deadline
  const deadline = d?.releaseByDeadline ?? { today: 0, soon: 0, later: 0 };
  const pieBuckets = [
    { key: "today", label: "Today", count: Math.max(0, deadline.today), color: CHART_COLORS.brick },
    { key: "soon", label: "1–2 days", count: Math.max(0, deadline.soon), color: CHART_COLORS.amber },
    { key: "later", label: "3+ days", count: Math.max(0, deadline.later), color: CHART_COLORS.green },
  ];
  const pieTotal = pieBuckets.reduce((s, b) => s + b.count, 0);
  const positivePie = pieBuckets.filter((b) => b.count > 0);
  let pieAngle = -Math.PI / 2;
  const pieSlices = positivePie.map((b) => {
    const span = (b.count / pieTotal) * Math.PI * 2;
    const start = pieAngle;
    const end = pieAngle + span;
    pieAngle = end;
    return {
      ...b,
      pct: Math.round((b.count / pieTotal) * 100),
      fullCircle: positivePie.length === 1,
      path: pieSlicePath(34, 34, 30, start, end),
    };
  });
  const activePie = hoveredPieKey ? pieSlices.find((s) => s.key === hoveredPieKey) ?? null : null;

  // 2) Overdue loans mini gauge
  const overdueLoans = Math.max(0, d?.overdueLoans ?? 0);
  const activeLoans = Math.max(0, d?.activeLoans ?? 0);
  const overdueRatio = activeLoans > 0 ? Math.min(1, overdueLoans / activeLoans) : 0;
  const overduePct = Math.round(overdueRatio * 100);
  const overdueSeverity = overdueLoans === 0
    ? { color: CHART_COLORS.green, label: "All clear" }
    : getOverdueSeverity(overdueRatio);
  const gaugeR = 46;
  const gaugeArcLen = Math.PI * gaugeR;
  const gaugeDashOffset = gaugeArcLen * (1 - overdueRatio);

  // 3) Reservation offers horizontal bars
  const offers = d?.reservationOffers ?? { ready: 0, waiting: 0, fulfilled: 0, expired: 0 };
  const offerBars = [
    { key: "ready", label: "Offered", count: Math.max(0, offers.ready), color: CHART_COLORS.teal },
    { key: "waiting", label: "Waiting", count: Math.max(0, offers.waiting), color: CHART_COLORS.amber },
    { key: "fulfilled", label: "Fulfilled", count: Math.max(0, offers.fulfilled), color: CHART_COLORS.green },
  ];
  const offerTotal = offerBars.reduce((s, b) => s + b.count, 0);
  const maxOffer = Math.max(1, ...offerBars.map((b) => b.count));
  const activeOffer = hoveredOfferKey ? offerBars.find((b) => b.key === hoveredOfferKey) ?? null : null;

  // 4) Pending COR donut
  const cor = d?.corSummary ?? { pending: 0, approved: 0, rejected: 0, oldestWaitingDays: null, submissionsLast7Days: [] };
  const corSlices = [
    { key: "pending", label: "Pending", count: Math.max(0, cor.pending), color: CHART_COLORS.amber },
    { key: "approved", label: "Approved", count: Math.max(0, cor.approved), color: CHART_COLORS.green },
    { key: "rejected", label: "Rejected", count: Math.max(0, cor.rejected), color: CHART_COLORS.brick },
  ];
  const corTotal = corSlices.reduce((s, b) => s + b.count, 0);
  const positiveCor = corSlices.filter((s) => s.count > 0);
  const corR = 26;
  const corCirc = 2 * Math.PI * corR;
  let corOffset = 0;
  const corSegments = positiveCor.map((s) => {
    const segLen = (s.count / corTotal) * corCirc;
    const gap = positiveCor.length > 1 ? Math.min(2.4, segLen * 0.12) : 0;
    const length = Math.max(1, segLen - gap);
    const currentOffset = corOffset;
    corOffset += segLen;
    return {
      ...s,
      pct: Math.round((s.count / corTotal) * 100),
      dashArray: `${length} ${corCirc - length}`,
      dashOffset: -currentOffset,
    };
  });
  const activeCor = hoveredCorKey ? corSegments.find((s) => s.key === hoveredCorKey) ?? null : null;

  const activitySeries = rangeDays === 30 ? (d?.activityLast30Days ?? []) : (d?.activityLast7Days ?? []);

  return (
    <div className="page circ-overview-page">
      <PageHero
        eyebrow="Administration · Circulation"
        title="Circulation overview"
        description="Live queues, lending activity, and desk workflows across the library."
      />

      {overview.loading && !d ? (
        <div className="circ-dash" role="status" aria-label="Loading circulation overview">
          <div className="circ-kpi-grid">
            <ChartSkeleton height={184} />
            <ChartSkeleton height={184} />
            <ChartSkeleton height={184} />
            <ChartSkeleton height={184} />
          </div>
          <ChartSkeleton height={310} />
          <div className="circ-split-grid">
            <ChartSkeleton height={310} />
            <ChartSkeleton height={310} />
          </div>
          <ChartSkeleton height={240} />
        </div>
      ) : overview.error || !d ? (
        <div className="circ-dash">
          <ChartError
            message={overview.error ?? "Could not load circulation overview."}
            onRetry={() => void overview.reload()}
          />
        </div>
      ) : (
        <div className="circ-dash">
          {/* 1. Top 4 KPI mini-chart cards — full width, equal height */}
          <section className="circ-kpi-grid" aria-label="Circulation KPIs">
            {/* Awaiting release: pie by pickup deadline */}
            <Link to={`${T.requests}?tab=release`} className="circ-kpi-card">
              <div className="circ-kpi-card__head">
                <span className="circ-kpi-card__label">
                  <span className="circ-kpi-card__icon" aria-hidden="true">
                    <PackageCheck size={15} strokeWidth={2} />
                  </span>
                  <span>Awaiting release</span>
                </span>
                <ArrowRight size={14} className="circ-kpi-card__arrow" aria-hidden="true" />
              </div>

              <div className="circ-kpi-card__num-row">
                <strong className="circ-kpi-card__value">
                  <CountInt value={d.awaitingRelease} />
                </strong>
                <span className="circ-kpi-card__tip">
                  {activePie ? `${activePie.label}: ${activePie.count} (${activePie.pct}%)` : "By pickup deadline"}
                </span>
              </div>

              <div className="circ-kpi-chart">
                {pieTotal === 0 ? (
                  <div className="circ-mini-empty">No books awaiting pickup</div>
                ) : (
                  <div className="circ-mini-pie-row">
                    <svg viewBox="0 0 68 68" width={68} height={68} className="circ-mini-svg" aria-hidden="true">
                      <circle cx="34" cy="34" r="30" fill="var(--color-line-soft)" />
                      {pieSlices.map((slice, idx) =>
                        slice.fullCircle ? (
                          <motion.circle
                            key={slice.key}
                            cx="34"
                            cy="34"
                            r="30"
                            fill={slice.color}
                            opacity={hoveredPieKey && hoveredPieKey !== slice.key ? 0.45 : 1}
                            initial={reducedMotion ? false : { scale: 0.72, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ duration: reducedMotion ? 0 : 0.45 }}
                            onMouseEnter={() => setHoveredPieKey(slice.key)}
                            onMouseLeave={() => setHoveredPieKey(null)}
                          />
                        ) : (
                          <motion.path
                            key={slice.key}
                            d={slice.path}
                            fill={slice.color}
                            stroke="var(--color-paper)"
                            strokeWidth="1.5"
                            opacity={hoveredPieKey && hoveredPieKey !== slice.key ? 0.45 : 1}
                            initial={reducedMotion ? false : { opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: reducedMotion ? 0 : 0.35, delay: reducedMotion ? 0 : idx * 0.06 }}
                            onMouseEnter={() => setHoveredPieKey(slice.key)}
                            onMouseLeave={() => setHoveredPieKey(null)}
                          />
                        ),
                      )}
                    </svg>
                    <ul className="circ-mini-legend" aria-hidden="true">
                      {pieBuckets.map((b) => (
                        <li
                          key={b.key}
                          className={hoveredPieKey === b.key ? "is-active" : undefined}
                          onMouseEnter={() => setHoveredPieKey(b.key)}
                          onMouseLeave={() => setHoveredPieKey(null)}
                        >
                          <span className="circ-mini-dot" style={{ backgroundColor: b.color }} />
                          <span className="circ-mini-legend__name">{b.label}</span>
                          <strong>{b.count}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Link>

            {/* Overdue loans: gauge of overdue vs active loans */}
            <Link to={T.returns} className="circ-kpi-card">
              <div className="circ-kpi-card__head">
                <span className="circ-kpi-card__label">
                  <span className="circ-kpi-card__icon" aria-hidden="true">
                    <Clock size={15} strokeWidth={2} />
                  </span>
                  <span>Overdue loans</span>
                </span>
                <ArrowRight size={14} className="circ-kpi-card__arrow" aria-hidden="true" />
              </div>

              <div className="circ-kpi-card__num-row">
                <strong className="circ-kpi-card__value">
                  <CountInt value={overdueLoans} />
                </strong>
                <span className="circ-kpi-card__tip">
                  {activeLoans === 0 ? "No active loans" : `${overduePct}% of ${activeLoans} active`}
                </span>
              </div>

              <div className="circ-kpi-chart circ-kpi-chart--center">
                {activeLoans === 0 ? (
                  <div className="circ-mini-empty">No active loans right now</div>
                ) : (
                  <div className="circ-mini-gauge">
                    <svg viewBox="0 0 132 74" width={128} height={70} aria-hidden="true">
                      <path
                        d="M 20 62 A 46 46 0 0 1 112 62"
                        fill="none"
                        stroke="var(--color-line-soft)"
                        strokeWidth="10"
                        strokeLinecap="round"
                      />
                      <motion.path
                        d="M 20 62 A 46 46 0 0 1 112 62"
                        fill="none"
                        stroke={overdueSeverity.color}
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={`${gaugeArcLen} ${gaugeArcLen}`}
                        initial={reducedMotion ? false : { strokeDashoffset: gaugeArcLen }}
                        animate={{ strokeDashoffset: gaugeDashOffset }}
                        transition={{ duration: reducedMotion ? 0 : 0.65, ease: [0.16, 1, 0.3, 1] }}
                      />
                      <text
                        x="66"
                        y="52"
                        textAnchor="middle"
                        fill={overdueLoans === 0 ? CHART_COLORS.forestDeep : overdueSeverity.color}
                        className="circ-mini-gauge__pct"
                      >
                        {overduePct}%
                      </text>
                      <text x="66" y="67" textAnchor="middle" fill={CHART_COLORS.muted} className="circ-mini-gauge__sub">
                        {overdueSeverity.label}
                      </text>
                    </svg>
                  </div>
                )}
              </div>
            </Link>

            {/* Reservation offers: horizontal bar */}
            <Link to={`${T.returns}?tab=waiting`} className="circ-kpi-card">
              <div className="circ-kpi-card__head">
                <span className="circ-kpi-card__label">
                  <span className="circ-kpi-card__icon" aria-hidden="true">
                    <CalendarClock size={15} strokeWidth={2} />
                  </span>
                  <span>Reservation offers</span>
                </span>
                <ArrowRight size={14} className="circ-kpi-card__arrow" aria-hidden="true" />
              </div>

              <div className="circ-kpi-card__num-row">
                <strong className="circ-kpi-card__value">
                  <CountInt value={offers.ready} />
                </strong>
                <span className="circ-kpi-card__tip">
                  {activeOffer ? `${activeOffer.label}: ${activeOffer.count}` : `${offers.waiting} waiting`}
                </span>
              </div>

              <div className="circ-kpi-chart">
                {offerTotal === 0 ? (
                  <div className="circ-mini-empty">No reservations recorded</div>
                ) : (
                  <div className="circ-mini-hbars" aria-hidden="true">
                    {offerBars.map((bar, idx) => {
                      const pct = bar.count > 0 ? Math.max(8, Math.round((bar.count / maxOffer) * 100)) : 0;
                      return (
                        <div
                          key={bar.key}
                          className={`circ-mini-hbar${hoveredOfferKey === bar.key ? " is-active" : ""}`}
                          onMouseEnter={() => setHoveredOfferKey(bar.key)}
                          onMouseLeave={() => setHoveredOfferKey(null)}
                        >
                          <span className="circ-mini-hbar__label">{bar.label}</span>
                          <span className="circ-mini-hbar__track">
                            <motion.span
                              className="circ-mini-hbar__fill"
                              style={{ backgroundColor: bar.color }}
                              initial={reducedMotion ? false : { width: 0 }}
                              animate={{ width: `${pct}%` }}
                              transition={{ duration: reducedMotion ? 0 : 0.45, delay: reducedMotion ? 0 : idx * 0.05 }}
                            />
                          </span>
                          <strong className="circ-mini-hbar__count">{bar.count}</strong>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Link>

            {/* Pending COR: donut Pending / Approved / Rejected */}
            <Link to={T.corReview} className="circ-kpi-card">
              <div className="circ-kpi-card__head">
                <span className="circ-kpi-card__label">
                  <span className="circ-kpi-card__icon" aria-hidden="true">
                    <FileCheck size={15} strokeWidth={2} />
                  </span>
                  <span>Pending COR</span>
                </span>
                <ArrowRight size={14} className="circ-kpi-card__arrow" aria-hidden="true" />
              </div>

              <div className="circ-kpi-card__num-row">
                <strong className="circ-kpi-card__value">
                  <CountInt value={cor.pending} />
                </strong>
                <span className="circ-kpi-card__tip">
                  {activeCor
                    ? `${activeCor.label}: ${activeCor.count} (${activeCor.pct}%)`
                    : cor.oldestWaitingDays !== null && cor.pending > 0
                      ? `Oldest: ${cor.oldestWaitingDays === 0 ? "today" : `${cor.oldestWaitingDays}d`}`
                      : "All reviewed"}
                </span>
              </div>

              <div className="circ-kpi-chart">
                {corTotal === 0 ? (
                  <div className="circ-mini-empty">No COR submissions yet</div>
                ) : (
                  <div className="circ-mini-pie-row">
                    <svg viewBox="0 0 68 68" width={68} height={68} className="circ-mini-svg" aria-hidden="true">
                      <circle cx="34" cy="34" r={corR} fill="none" stroke="var(--color-line-soft)" strokeWidth="9" />
                      {corSegments.map((seg, idx) => (
                        <motion.circle
                          key={seg.key}
                          cx="34"
                          cy="34"
                          r={corR}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth={hoveredCorKey === seg.key ? 11 : 9}
                          strokeDasharray={seg.dashArray}
                          strokeDashoffset={seg.dashOffset}
                          transform="rotate(-90 34 34)"
                          opacity={hoveredCorKey && hoveredCorKey !== seg.key ? 0.4 : 1}
                          initial={reducedMotion ? false : { strokeDashoffset: -corCirc }}
                          animate={{ strokeDashoffset: seg.dashOffset }}
                          transition={{ duration: reducedMotion ? 0 : 0.55, delay: reducedMotion ? 0 : idx * 0.05 }}
                          onMouseEnter={() => setHoveredCorKey(seg.key)}
                          onMouseLeave={() => setHoveredCorKey(null)}
                        />
                      ))}
                      <text x="34" y="38" textAnchor="middle" fill={CHART_COLORS.forestDeep} className="circ-mini-donut__num">
                        {corTotal}
                      </text>
                    </svg>
                    <ul className="circ-mini-legend" aria-hidden="true">
                      {corSlices.map((s) => (
                        <li
                          key={s.key}
                          className={hoveredCorKey === s.key ? "is-active" : undefined}
                          onMouseEnter={() => setHoveredCorKey(s.key)}
                          onMouseLeave={() => setHoveredCorKey(null)}
                        >
                          <span className="circ-mini-dot" style={{ backgroundColor: s.color }} />
                          <span className="circ-mini-legend__name">{s.label}</span>
                          <strong>{s.count}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Link>
          </section>

          {/* 2. Large LINE chart: Loans issued vs returned with 7 / 30 day toggle */}
          <ChartCard
            title="Loans issued vs returned"
            subtitle={rangeDays === 30 ? "Daily lending activity over the last 30 days." : "Daily lending activity over the last 7 days."}
            icon={Activity}
            accent="green"
            action={
              <div className="admin-view-switch" role="tablist" aria-label="Activity date range">
                {([7, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    role="tab"
                    aria-selected={rangeDays === days}
                    className={`admin-view-switch__btn${rangeDays === days ? " is-active" : ""}`}
                    onClick={() => {
                      setRangeDays(days);
                      setSelectedDay(null);
                    }}
                  >
                    {days}d
                  </button>
                ))}
              </div>
            }
          >
            <AreaLineChart
              data={activitySeries}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
              periodLabel={rangeDays === 30 ? "last 30 days" : "this week"}
              emptyOnZero
              emptyMessage={`No loans issued or returned in the last ${rangeDays} days.`}
            />
          </ChartCard>

          {/* 3 & 4. Equal-height split row: Current workload DONUT + Requests by status BAR */}
          <section className="circ-split-grid" aria-label="Workload and daily requests">
            <ChartCard
              title="Current workload"
              subtitle="Open items across circulation queues. Select a slice to open it."
              icon={PieChart}
              accent="gold"
            >
              <DonutChart
                items={workloadItems}
                caption="open items"
                unitLabel="items"
                ariaLabel="Current workload"
                emptyMessage="All circulation queues are clear right now."
              />
            </ChartCard>

            <ChartCard
              title="Requests by status"
              subtitle="Borrowing requests submitted per day over the last 7 days."
              icon={BarChart3}
              accent="green"
            >
              <RequestsByStatusBarChart data={d.requestsByStatusLast7Days} />
            </ChartCard>
          </section>

          {/* 5. Books to Release table with book covers */}
          <ChartCard
            title="Books to release"
            subtitle="Approved borrowing requests and reservation offers awaiting pickup."
            icon={PackageCheck}
            accent="green"
            className="circ-release-card"
            action={
              <Link to={`${T.requests}?tab=release`} className="circ-card-action-link">
                <span>Pickup queue</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            }
          >
            <div className="staff-white-table-card circ-release-table">
              <RequestQueueTable
                rows={d.booksToRelease}
                pageSize={5}
                showCovers
                onOpen={(r) => setHandoverRequestId(r.requestId)}
              />
            </div>
          </ChartCard>

          {/* 6. Circulation screens: compact tiles with icon, live count, and arrow */}
          <ChartCard
            title="Circulation screens"
            subtitle="Jump straight to any desk workflow."
            icon={LayoutGrid}
            accent="gold"
          >
            <div className="circ-screens-grid">
              {screenTiles.map(({ label, to, icon: Icon, count }) => (
                <Link key={to} to={to} className="circ-screen-tile">
                  <span className="circ-screen-tile__icon" aria-hidden="true">
                    <Icon size={16} strokeWidth={2} />
                  </span>
                  <span className="circ-screen-tile__label">{label}</span>
                  <span className="circ-screen-tile__count">{count.toLocaleString()}</span>
                  <ArrowRight size={14} className="circ-screen-tile__arrow" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </ChartCard>
        </div>
      )}
      {handoverRequestId && (
        <HandoverModal
          requestId={handoverRequestId}
          onClose={() => setHandoverRequestId(null)}
          onCompleted={() => overview.reload()}
        />
      )}
    </div>
  );
}
