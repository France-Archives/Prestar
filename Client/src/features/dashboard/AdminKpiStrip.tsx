import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileCheck,
  Users,
} from "lucide-react";
import type { AdminDashboardData } from "@/types";
import { ROUTES } from "@/app/routeConfig";
import { useCountUp } from "@/hooks/useCountUp";
import { CHART_COLORS, getOverdueSeverity } from "@/components/charts/tokens";
import "./AdminKpiStrip.css";

const DRAW_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function AnimatedInt({ value, className }: { value: number; className?: string }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(Math.max(0, value), 900);
  return (
    <span ref={ref} className={className}>
      {Math.round(shown).toLocaleString()}
    </span>
  );
}

/** Mini 7-day sparkline using real `activityLast7Days` loansIssued counts. */
function ActivitySparkline({
  days,
  reducedMotion,
}: {
  days: AdminDashboardData["activityLast7Days"];
  reducedMotion: boolean;
}) {
  if (!days || days.length < 2) return null;

  const width = 160;
  const height = 44;
  const padX = 4;
  const padY = 6;
  const values = days.map((d) => Math.max(0, d.loansIssued));
  const max = Math.max(1, ...values);
  const stepX = (width - padX * 2) / (values.length - 1);

  const pts = values.map((v, i) => ({
    x: padX + i * stepX,
    y: height - padY - (v / max) * (height - padY * 2),
  }));

  const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;
  const last = pts[pts.length - 1];

  return (
    <svg
      className="admin-bento__sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Loans issued over the last ${days.length} days: ${values.join(", ")}`}
    >
      <defs>
        <linearGradient id="adminBentoSparkGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={CHART_COLORS.forest} stopOpacity="0.22" />
          <stop offset="100%" stopColor={CHART_COLORS.forest} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <motion.path
        d={areaPath}
        fill="url(#adminBentoSparkGrad)"
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.65, ease: DRAW_EASE }}
      />
      <motion.path
        d={linePath}
        fill="none"
        stroke={CHART_COLORS.forest}
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reducedMotion ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.75, ease: DRAW_EASE }}
      />
      <circle
        cx={last.x}
        cy={last.y}
        r="3.2"
        fill={CHART_COLORS.amber}
        stroke={CHART_COLORS.paper}
        strokeWidth="1.5"
      />
    </svg>
  );
}

/** Compact circular progress ring showing overdue loans as a share of active loans. */
function OverdueRing({
  overdue,
  active,
  reducedMotion,
}: {
  overdue: number;
  active: number;
  reducedMotion: boolean;
}) {
  const ratio = active > 0 ? Math.max(0, Math.min(1, overdue / active)) : 0;
  const percent = Math.round(ratio * 100);
  const severity = getOverdueSeverity(ratio);
  const r = 24;
  const circumference = 2 * Math.PI * r;
  const targetOffset = circumference * (1 - ratio);

  return (
    <div className="admin-bento__ring-wrap">
      <svg
        className="admin-bento__ring"
        viewBox="0 0 60 60"
        width="60"
        height="60"
        role="img"
        aria-label={`${percent}% overdue (${overdue} of ${active} active loans). Status: ${overdue === 0 ? "All clear" : severity.label}.`}
      >
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={CHART_COLORS.lineSoft}
          strokeWidth="6"
        />
        <motion.circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={overdue === 0 ? CHART_COLORS.green : severity.color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          transform="rotate(-90 30 30)"
          initial={reducedMotion ? false : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={{ duration: reducedMotion ? 0 : 0.75, ease: DRAW_EASE }}
        />
      </svg>
      <span className="admin-bento__ring-pct" aria-hidden="true">
        {percent}%
      </span>
    </div>
  );
}

export function AdminKpiStripSkeleton() {
  return (
    <div className="admin-kpi-bento admin-kpi-bento--loading" role="status" aria-label="Loading library metrics">
      <div className="admin-bento-card admin-bento-card--lead admin-bento-card--skeleton">
        <div className="skeleton" style={{ height: 14, width: "42%" }} />
        <div className="skeleton" style={{ height: 38, width: "32%", marginTop: 10 }} />
        <div className="skeleton" style={{ height: 40, width: "100%", marginTop: "auto" }} />
      </div>
      <div className="admin-bento-card admin-bento-card--skeleton">
        <div className="skeleton" style={{ height: 14, width: "54%" }} />
        <div className="skeleton" style={{ height: 38, width: "40%", marginTop: 10 }} />
        <div className="skeleton" style={{ height: 14, width: "75%", marginTop: "auto" }} />
      </div>
      <div className="admin-bento-card admin-bento-card--skeleton">
        <div className="skeleton" style={{ height: 14, width: "48%" }} />
        <div className="skeleton" style={{ height: 32, width: "50%", marginTop: 10 }} />
        <div className="skeleton" style={{ height: 10, width: "100%", marginTop: "auto" }} />
      </div>
      <div className="admin-bento-card admin-bento-card--cor admin-bento-card--skeleton">
        <div className="skeleton" style={{ height: 14, width: "55%", opacity: 0.25 }} />
        <div className="skeleton" style={{ height: 38, width: "35%", marginTop: 10, opacity: 0.25 }} />
        <div className="skeleton" style={{ height: 32, width: "65%", marginTop: "auto", opacity: 0.25 }} />
      </div>
      <span className="sr-only">Loading dashboard statistics…</span>
    </div>
  );
}

export function AdminKpiStrip({ data }: { data: AdminDashboardData }) {
  const reducedMotion = Boolean(useReducedMotion());

  const active = Math.max(0, data.activeLoans);
  const overdue = Math.max(0, data.overdueLoans);
  const students = Math.max(0, data.totalStudents);
  const librarians = Math.max(0, data.totalLibrarians);
  const pendingCor = Math.max(0, data.pendingCorReviews);

  const overdueRatio = active > 0 ? Math.min(1, overdue / active) : 0;
  const overdueSeverity = getOverdueSeverity(overdueRatio);
  const overdueStatusText =
    overdue === 0
      ? "All clear"
      : overdueSeverity.tone === "brick"
        ? "High overdue"
        : overdueSeverity.tone === "amber"
          ? "Watch closely"
          : "Healthy";

  const totalUsers = students + librarians;
  const studentPct = totalUsers > 0 ? Math.round((students / totalUsers) * 100) : 0;
  const librarianPct = totalUsers > 0 ? 100 - studentPct : 0;

  const days = data.activityLast7Days ?? [];
  const issued7d = days.reduce((sum, day) => sum + Math.max(0, day.loansIssued), 0);
  const returns7d = days.reduce((sum, day) => sum + Math.max(0, day.returns), 0);
  const hasAnyMetrics = active > 0 || overdue > 0 || totalUsers > 0 || pendingCor > 0 || issued7d > 0 || returns7d > 0;

  if (!hasAnyMetrics) {
    return (
      <section className="admin-kpi-bento-empty" aria-label="Library key performance indicators">
        <p className="admin-kpi-bento-empty__title">No library activity recorded yet</p>
        <p className="admin-kpi-bento-empty__text">
          Circulation counts, overdue health, user split, and pending COR reviews will appear here as soon as records exist.
        </p>
      </section>
    );
  }

  return (
    <section className="admin-kpi-bento" aria-label="Library key performance indicators">
      {/* 1. Lead Card: Active Loans + Real 7-day Sparkline */}
      <Link to={ROUTES.staff.returns} className="admin-bento-card admin-bento-card--lead">
        <div className="admin-bento-card__head">
          <span className="admin-bento-card__eyebrow">
            <BookOpen size={15} aria-hidden="true" />
            <span>Active loans</span>
          </span>
          <span className="admin-bento-card__pill admin-bento-card__pill--forest">
            {days.length > 0 ? `${days.length}-day activity` : "Live circulation"}
          </span>
        </div>

        <div className="admin-bento-card__lead-body">
          <div className="admin-bento-card__metric-col">
            <strong className="admin-bento-card__value admin-bento-card__value--lead">
              <AnimatedInt value={active} />
            </strong>
            <span className="admin-bento-card__sub">
              {days.length > 0
                ? `${issued7d} issued · ${returns7d} returned`
                : "Currently checked out"}
            </span>
          </div>

          <ActivitySparkline days={days} reducedMotion={reducedMotion} />
        </div>

        <span className="admin-bento-card__footer-link">
          <span>View loans &amp; returns</span>
          <ArrowRight size={14} aria-hidden="true" />
        </span>
      </Link>

      {/* 2. Overdue Loans + Progress Ring (overdue vs active) */}
      <Link
        to={`${ROUTES.staff.returns}?tab=returns`}
        className={`admin-bento-card admin-bento-card--overdue admin-bento-card--tone-${overdue === 0 ? "ok" : overdueSeverity.tone}`}
      >
        <div className="admin-bento-card__head">
          <span className="admin-bento-card__eyebrow">
            {overdue === 0 ? (
              <CheckCircle2 size={15} aria-hidden="true" />
            ) : (
              <AlertTriangle size={15} aria-hidden="true" />
            )}
            <span>Overdue loans</span>
          </span>
          <span className={`admin-bento-card__pill admin-bento-card__pill--${overdue === 0 ? "ok" : overdueSeverity.tone}`}>
            {overdueStatusText}
          </span>
        </div>

        <div className="admin-bento-card__overdue-body">
          <div className="admin-bento-card__metric-col">
            <strong className="admin-bento-card__value">
              <AnimatedInt value={overdue} />
            </strong>
            <span className="admin-bento-card__sub">
              {active > 0 ? `of ${active} active` : "No active loans"}
            </span>
          </div>
          <OverdueRing overdue={overdue} active={active} reducedMotion={reducedMotion} />
        </div>
      </Link>

      {/* 3. Users Split Card: Students vs Librarians */}
      <div className="admin-bento-card admin-bento-card--users">
        <div className="admin-bento-card__head">
          <span className="admin-bento-card__eyebrow">
            <Users size={15} aria-hidden="true" />
            <span>Users split</span>
          </span>
          <span className="admin-bento-card__total">{totalUsers.toLocaleString()} total</span>
        </div>

        <div className="admin-bento-users__grid">
          <Link to={ROUTES.admin.users} className="admin-bento-users__item">
            <span className="admin-bento-users__dot admin-bento-users__dot--students" aria-hidden="true" />
            <span className="admin-bento-users__label">Students</span>
            <strong className="admin-bento-users__count">
              <AnimatedInt value={students} />
            </strong>
            <span className="admin-bento-users__pct">{studentPct}%</span>
          </Link>

          <Link to={ROUTES.admin.librarians} className="admin-bento-users__item">
            <span className="admin-bento-users__dot admin-bento-users__dot--librarians" aria-hidden="true" />
            <span className="admin-bento-users__label">Librarians</span>
            <strong className="admin-bento-users__count">
              <AnimatedInt value={librarians} />
            </strong>
            <span className="admin-bento-users__pct">{librarianPct}%</span>
          </Link>
        </div>

        <div
          className="admin-bento-users__bar"
          role="img"
          aria-label={`User split: ${students} students (${studentPct}%) and ${librarians} librarians (${librarianPct}%)`}
        >
          <motion.div
            className="admin-bento-users__bar-seg admin-bento-users__bar-seg--students"
            style={{ width: `${studentPct}%`, transformOrigin: "left" }}
            initial={reducedMotion ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.65, ease: DRAW_EASE }}
          />
          <motion.div
            className="admin-bento-users__bar-seg admin-bento-users__bar-seg--librarians"
            style={{ width: `${librarianPct}%`, transformOrigin: "left" }}
            initial={reducedMotion ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.65, delay: reducedMotion ? 0 : 0.1, ease: DRAW_EASE }}
          />
        </div>
      </div>

      {/* 4. Highlighted Action Card: Pending COR */}
      <div className="admin-bento-card admin-bento-card--cor">
        <div className="admin-bento-card__head">
          <span className="admin-bento-card__eyebrow">
            <FileCheck size={15} aria-hidden="true" />
            <span>Pending COR</span>
          </span>
          <span className={`admin-bento-card__badge${pendingCor > 0 ? " is-urgent" : ""}`}>
            {pendingCor > 0 ? `${pendingCor} waiting` : "All clear"}
          </span>
        </div>

        <div className="admin-bento-card__metric-col">
          <strong className="admin-bento-card__value admin-bento-card__value--cor">
            <AnimatedInt value={pendingCor} />
          </strong>
          <span className="admin-bento-card__sub admin-bento-card__sub--cor">
            {pendingCor > 0
              ? "Student registrations to verify"
              : "No pending submissions"}
          </span>
        </div>

        <Link to={ROUTES.staff.corReview} className="admin-bento-card__cta">
          <span>Review now</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
