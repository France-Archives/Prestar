import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  CircleDollarSign,
  Clock,
  FileCheck,
  Flame,
  PackageCheck,
  PieChart,
  ScrollText,
  Undo2,
  UserCog,
} from "lucide-react";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useCountUp } from "@/hooks/useCountUp";
import { formatPeso } from "@/utils/formatCurrency";
import * as reportsService from "@/services/reportsService";
import { AdminKpiStrip, DashboardLiveStatus } from "@/features/dashboard/DashboardVisuals";
import {
  AreaLineChart,
  ChartCard,
  ChartError,
  ChartSkeleton,
  DonutChart,
  HBarList,
  HeatStrip,
  RadialGauge,
} from "@/components/charts";

const QUICK = [
  { label: "Ready for pickup", to: `${ROUTES.staff.requests}?tab=release`, icon: PackageCheck },
  { label: "Returns and loans", to: ROUTES.staff.returns, icon: Undo2 },
  { label: "COR review", to: ROUTES.staff.corReview, icon: FileCheck },
  { label: "Invite a Librarian", to: ROUTES.admin.librarians, icon: UserCog },
  { label: "Audit logs", to: ROUTES.admin.auditLogs, icon: ScrollText },
];

function AdminFinesWidget({ balance }: { balance: number }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(balance, 1150);

  return (
    <div className="admin-fines-widget">
      <div className="admin-fines-widget__amount-wrap">
        <strong ref={ref} className="admin-fines-widget__amount">
          {formatPeso(shown)}
        </strong>
        <span className="admin-fines-widget__badge">
          {balance === 0 ? "All settled" : "Outstanding balance"}
        </span>
      </div>

      <div className="admin-fines-widget__meter" aria-hidden="true">
        <div
          className="admin-fines-widget__meter-bar"
          style={{ width: balance > 0 ? "100%" : "0%" }}
        />
      </div>

      <p className="admin-fines-widget__note">
        {balance === 0
          ? "There are currently no unpaid or partially paid student fines."
          : "Accumulated across overdue, damaged, or lost book penalties."}
      </p>

      <Link to={ROUTES.staff.fines} className="admin-fines-widget__cta">
        <span>Review student fines</span>
        <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

export default function AdminDashboardPage() {
  const dash = useAsync(() => reportsService.getAdminDashboard(), []);
  const topRanking = useAsync(() => reportsService.getTopBorrowedBooks(7), []);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const d = dash.data;
  const activeSelectedDay =
    selectedDay ?? d?.activityLast7Days[d.activityLast7Days.length - 1]?.date ?? null;

  // Most Borrowed list: if topRanking has non-zero records, use them; otherwise fallback to dashboard popularBooks
  const topBooksList = useMemo(() => {
    if (
      topRanking.data &&
      topRanking.data.length > 0 &&
      topRanking.data.some((b) => b.loanCount > 0)
    ) {
      return topRanking.data.map((b) => ({
        id: String(b.bookId),
        bookId: String(b.bookId),
        title: b.title,
        count: b.loanCount,
        coverImageUrl: b.coverImageUrl,
      }));
    }
    return (d?.popularBooks ?? []).map((b) => ({
      id: b.bookId,
      bookId: b.bookId,
      title: b.title,
      count: b.loanCount,
      coverImageUrl: b.book?.coverImageUrl ?? null,
    }));
  }, [topRanking.data, d?.popularBooks]);

  return (
    <div className="page admin-dashboard">
      <PageHero
        eyebrow="Admin"
        title="Dashboard"
        description="Live circulation counts and administration shortcuts."
      />

      <div className="dashboard-action-row">
        <div className="dashboard-action-row__chips">
          {QUICK.slice(0, 2).map(({ label, to, icon: Icon }) => (
            <Link key={to} to={to} className="dashboard-action-chip">
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </div>
        <div className="dashboard-action-row__live">
          <DashboardLiveStatus />
        </div>
      </div>

      {dash.loading && !d ? (
        <div className="dashboard-layout">
          <ChartSkeleton height={136} />
          <div className="admin-dashboard__row-2col">
            <ChartSkeleton height={320} />
            <ChartSkeleton height={320} />
          </div>
          <div className="admin-dashboard__row-3col">
            <ChartSkeleton height={260} />
            <ChartSkeleton height={260} />
            <ChartSkeleton height={260} />
          </div>
          <div className="admin-dashboard__row-full">
            <ChartSkeleton height={220} />
          </div>
        </div>
      ) : dash.error || !d ? (
        <div className="dashboard-layout">
          <ChartError
            message={dash.error ?? "Could not load the admin analytics dashboard."}
            onRetry={() => void dash.reload()}
          />
        </div>
      ) : (
        <div className="dashboard-layout">
          {/* KPI Strip */}
          <AdminKpiStrip data={d} />

          {/* Administration Shortcuts */}
          <section className="dashboard-shortcuts" aria-label="Administration shortcuts">
            {QUICK.slice(2).map(({ label, to, icon: Icon }) => (
              <Link key={to} to={to}>
                <Icon size={17} aria-hidden="true" />
                {label}
              </Link>
            ))}
          </section>

          {/* 2-Column Row: Library Activity & Copies by Status */}
          <div className="admin-dashboard__row-2col">
            <ChartCard
              title="Library activity"
              subtitle="Loans issued and returns over the last 7 days."
              icon={Activity}
              accent="green"
              className="admin-dashboard__activity-card"
            >
              <AreaLineChart
                data={d.activityLast7Days}
                selectedDay={activeSelectedDay}
                onSelectDay={setSelectedDay}
              />
            </ChartCard>

            <ChartCard
              title="Copies by status"
              subtitle="Collection distribution across copy states."
              icon={PieChart}
              accent="gold"
              className="admin-dashboard__copies-card"
            >
              <DonutChart counts={d.copiesByStatus} />
            </ChartCard>
          </div>

          {/* 3-Column Row: Most Borrowed, Overdue Share, Unpaid Fines */}
          <div className="admin-dashboard__row-3col">
            <ChartCard
              title="Most borrowed"
              subtitle="Ranked titles by circulation volume."
              icon={Flame}
              accent="gold"
              className="admin-dashboard__books-card"
            >
              <HBarList items={topBooksList} maxItems={5} />
            </ChartCard>

            <ChartCard
              title="Overdue share"
              subtitle="Active loan health and overdue proportion."
              icon={Clock}
              accent="gold"
              className="admin-dashboard__ratio-card"
            >
              <RadialGauge
                value={d.overdueLoans}
                total={d.activeLoans}
                label="overdue"
              />
            </ChartCard>

            <ChartCard
              title="Unpaid fines"
              subtitle="Outstanding balance across student accounts."
              icon={CircleDollarSign}
              accent="green"
              className="admin-dashboard__fines-card"
            >
              <AdminFinesWidget balance={d.unpaidFineBalance} />
            </ChartCard>
          </div>

          {/* Full-width Row: Seven-Day Intensity Heat Strip */}
          <div className="admin-dashboard__row-full">
            <ChartCard
              title="Seven-day intensity"
              subtitle="Daily circulation volume matrix across the recent activity period."
              icon={CalendarDays}
              accent="green"
              className="admin-dashboard__heat-card"
            >
              <HeatStrip
                days={d.activityLast7Days}
                selectedDay={activeSelectedDay}
                onSelectDay={setSelectedDay}
              />
            </ChartCard>
          </div>
        </div>
      )}
    </div>
  );
}
