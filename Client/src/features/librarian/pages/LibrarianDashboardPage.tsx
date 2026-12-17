import { Link, Navigate } from "react-router-dom";
import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  CalendarClock,
  ClipboardCheck,
  Clock,
  FileCheck,
  PackageCheck,
  PieChart,
  Undo2,
} from "lucide-react";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import ScanQrButton from "../components/ScanQrButton";
import { useAsync } from "@/hooks/useAsync";
import * as reportsService from "@/services/reportsService";
import {
  AreaLineChart,
  CHART_COLORS,
  ChartCard,
  ChartError,
  ChartSkeleton,
  DonutChart,
  PendingCorCard,
  RadialGauge,
  WorkQueueBarChart,
} from "@/components/charts";
import StaffKpiCards from "../components/StaffKpiCards";
import "@/features/admin/pages/AdminDashboardPage.css";
import "./LibrarianDashboardPage.css";

const SHORTCUTS = [
  { label: "Books to release", to: `${ROUTES.staff.requests}?tab=release`, icon: PackageCheck },
  { label: "Borrowing requests", to: ROUTES.staff.requests, icon: ClipboardCheck },
  { label: "Returns & loans", to: ROUTES.staff.returns, icon: Undo2 },
  { label: "COR review", to: ROUTES.staff.corReview, icon: FileCheck },
];

export default function LibrarianDashboardPage() {
  const { user } = useAuth();
  const adminView = user?.role === "ADMIN";
  const analytics = useAsync(() => reportsService.getStaffDashboardAnalytics(), [], !adminView);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const d = analytics.data;

  const workQueueItems = useMemo(() => {
    if (!d) return [];
    return [
      {
        key: "pendingRequests",
        label: "Pending requests",
        count: d.queues.pendingRequests,
        to: ROUTES.staff.requests,
        color: CHART_COLORS.amber,
        icon: ClipboardCheck,
      },
      {
        key: "booksToRelease",
        label: "Books to release",
        count: d.queues.booksToRelease,
        to: `${ROUTES.staff.requests}?tab=release`,
        color: CHART_COLORS.forest,
        icon: PackageCheck,
      },
      {
        key: "activeLoans",
        label: "Active loans",
        count: d.queues.activeLoans,
        to: ROUTES.staff.returns,
        color: CHART_COLORS.green,
        icon: BookOpenCheck,
      },
      {
        key: "waitingReservations",
        label: "Waiting reservations",
        count: d.queues.waitingReservations,
        to: `${ROUTES.staff.returns}?tab=waiting`,
        color: CHART_COLORS.teal,
        icon: CalendarClock,
      },
      {
        key: "pendingCor",
        label: "Pending COR",
        count: d.queues.pendingCor,
        to: ROUTES.staff.corReview,
        color: CHART_COLORS.brick,
        icon: FileCheck,
      },
    ];
  }, [d]);

  if (adminView) return <Navigate to={ROUTES.admin.dashboard} replace />;

  const queues = d?.queues;
  const activeLoans = queues?.activeLoans ?? 0;
  const overdueLoans = queues?.overdueLoans ?? 0;

  return (
    <div className="page librarian-dashboard-page">
      <PageHero
        eyebrow="Circulation"
        title="Circulation dashboard"
        description="Work queues, 7-day circulation activity, and collection health."
        actions={<ScanQrButton />}
      />

      <nav className="admin-dash-shortcuts" aria-label="Circulation shortcuts">
        {SHORTCUTS.map(({ label, to, icon: Icon }) => (
          <Link key={to} to={to} className="admin-dash-shortcut">
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      {analytics.loading && !d ? (
        <div className="staff-dash" role="status" aria-label="Loading circulation dashboard">
          <div className="staff-skeleton-kpi">
            <ChartSkeleton height={134} />
            <ChartSkeleton height={134} />
            <ChartSkeleton height={134} />
            <ChartSkeleton height={134} />
          </div>
          <div className="staff-primary-grid">
            <ChartSkeleton height={320} />
            <ChartSkeleton height={320} />
          </div>
          <div className="staff-work-grid">
            <ChartSkeleton height={260} />
            <ChartSkeleton height={260} />
            <ChartSkeleton height={260} />
          </div>
        </div>
      ) : analytics.error || !d || !queues ? (
        <div className="staff-dash">
          <ChartError
            message={analytics.error ?? "Could not load circulation analytics."}
            onRetry={() => void analytics.reload()}
          />
        </div>
      ) : (
        <div className="staff-dash">
          {/* 1. Top row: 4 KPI chart cards */}
          <StaffKpiCards data={d} />

          {/* 2 & 3. Line chart (7-day Issued vs Returns with Both/Issued/Returns toggle) + Copies by status donut */}
          <section className="staff-primary-grid" aria-label="Circulation and collection">
            <ChartCard
              title="Circulation"
              subtitle="Loans issued and returns over the last 7 days."
              icon={Activity}
              accent="green"
            >
              <AreaLineChart
                data={d.activityLast7Days}
                selectedDay={selectedDay}
                onSelectDay={setSelectedDay}
              />
            </ChartCard>

            <ChartCard
              title="Copies by status"
              subtitle="Tap a status to inspect its share of the collection."
              icon={PieChart}
              accent="gold"
            >
              <DonutChart counts={d.copiesByStatus} />
            </ChartCard>
          </section>

          {/* 4, 5, 6. Work queue comparison bar chart + Overdue share gauge + Pending COR card */}
          <section className="staff-work-grid" aria-label="Work queues and attention">
            <ChartCard
              title="Work queue comparison"
              subtitle="Open circulation queues and pending COR."
              icon={BarChart3}
              accent="green"
            >
              <WorkQueueBarChart items={workQueueItems} />
            </ChartCard>

            <article className="admin-attention-card">
              <div className="admin-attention-card__head">
                <span className="admin-attention-card__label">
                  <Clock size={15} aria-hidden="true" />
                  <span>Overdue share</span>
                </span>
                <span
                  className={`admin-attention-card__pill ${
                    overdueLoans === 0
                      ? "admin-attention-card__pill--ok"
                      : "admin-attention-card__pill--warn"
                  }`}
                >
                  {overdueLoans === 0 ? "All clear" : `${overdueLoans} overdue`}
                </span>
              </div>

              <div className="admin-attention-card__body">
                <RadialGauge
                  value={overdueLoans}
                  total={activeLoans}
                  label="overdue"
                  size={168}
                />
              </div>

              <div className="admin-attention-card__footer">
                <Link
                  to={`${ROUTES.staff.returns}?tab=returns`}
                  className="admin-attention-card__link"
                >
                  <span>Open overdue list</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </article>

            <PendingCorCard summary={d.corSummary} />
          </section>
        </div>
      )}
    </div>
  );
}
