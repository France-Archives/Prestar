import { Link } from "react-router-dom";
import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  ArrowRight,
  CircleDollarSign,
  Clock,
  FileCheck,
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
import { formatDate } from "@/utils/formatDate";
import * as reportsService from "@/services/reportsService";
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
import "./AdminDashboardPage.css";

const SHORTCUTS = [
  { label: "Ready for pickup", to: `${ROUTES.staff.requests}?tab=release`, icon: PackageCheck },
  { label: "Returns & loans", to: ROUTES.staff.returns, icon: Undo2 },
  { label: "COR review", to: ROUTES.staff.corReview, icon: FileCheck },
  { label: "Add a librarian", to: ROUTES.admin.librarians, icon: UserCog },
  { label: "Audit logs", to: ROUTES.admin.auditLogs, icon: ScrollText },
];

type CirculationView = "line" | "heatmap";

function CountInt({ value }: { value: number }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(Math.max(0, value), 850);
  return <span ref={ref}>{Math.round(shown).toLocaleString()}</span>;
}

function CountPeso({ value }: { value: number }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(Math.max(0, value), 900);
  return <span ref={ref}>{formatPeso(shown)}</span>;
}

export default function AdminDashboardPage() {
  const dash = useAsync(() => reportsService.getAdminDashboard(), []);
  const topRanking = useAsync(() => reportsService.getTopBorrowedBooks(7), []);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [circulationView, setCirculationView] = useState<CirculationView>("line");
  const reducedMotion = Boolean(useReducedMotion());

  const d = dash.data;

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

  const students = Math.max(0, d?.totalStudents ?? 0);
  const librarians = Math.max(0, d?.totalLibrarians ?? 0);
  const totalUsers = students + librarians;
  const studentPct = totalUsers > 0 ? Math.round((students / totalUsers) * 100) : 0;
  const librarianPct = totalUsers > 0 ? 100 - studentPct : 0;
  const pendingCor = Math.max(0, d?.pendingCorReviews ?? 0);
  const unpaidBalance = Math.max(0, d?.unpaidFineBalance ?? 0);
  const activeLoans = Math.max(0, d?.activeLoans ?? 0);
  const overdueLoans = Math.max(0, d?.overdueLoans ?? 0);
  const activityDays = d?.activityLast7Days ?? [];

  return (
    <div className="page admin-dashboard">
      <PageHero
        eyebrow="Administration"
        title="Dashboard"
        description="Needs-attention queue, 7-day circulation, and collection overview."
      />

      {/* Quiet single-row shortcut strip */}
      <nav className="admin-dash-shortcuts" aria-label="Administration shortcuts">
        {SHORTCUTS.map(({ label, to, icon: Icon }) => (
          <Link key={to} to={to} className="admin-dash-shortcut">
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      {dash.loading && !d ? (
        <div className="admin-dash" role="status" aria-label="Loading admin dashboard">
          <div className="admin-dash-skeleton-row">
            <ChartSkeleton height={164} />
            <ChartSkeleton height={164} />
            <ChartSkeleton height={164} />
          </div>
          <div className="admin-primary-grid">
            <ChartSkeleton height={320} />
            <ChartSkeleton height={320} />
          </div>
          <ChartSkeleton height={220} />
        </div>
      ) : dash.error || !d ? (
        <div className="admin-dash">
          <ChartError
            message={dash.error ?? "Could not load the admin analytics dashboard."}
            onRetry={() => void dash.reload()}
          />
        </div>
      ) : (
        <div className="admin-dash">
          {/* LEVEL 1: Needs Attention (Pending COR lead + Overdue gauge + Unpaid fines) */}
          <section className="admin-dash-zone" aria-label="Needs attention">
            <div className="admin-dash-zone__head">
              <h2 className="admin-dash-zone__title">Needs attention</h2>
              <p className="admin-dash-zone__note">Items that may require staff action today.</p>
            </div>

            <div className="admin-attention-grid">
              {/* Pending COR Card (paper surface, thin forest top accent, primary green CTA) */}
              <article className="admin-attention-card admin-attention-card--lead">
                <div className="admin-attention-card__head">
                  <span className="admin-attention-card__label">
                    <FileCheck size={15} aria-hidden="true" />
                    <span>Pending COR</span>
                  </span>
                  <span
                    className={`admin-attention-card__pill ${
                      pendingCor > 0
                        ? "admin-attention-card__pill--urgent"
                        : "admin-attention-card__pill--ok"
                    }`}
                  >
                    {pendingCor > 0 ? `${pendingCor} waiting` : "All clear"}
                  </span>
                </div>

                <div className="admin-attention-card__body">
                  <strong className="admin-attention-card__value">
                    <CountInt value={pendingCor} />
                  </strong>
                  <p className="admin-attention-card__copy">
                    {pendingCor > 0
                      ? "Student registration documents waiting for verification."
                      : "No registrations waiting."}
                  </p>
                </div>

                <div className="admin-attention-card__footer">
                  <Link to={ROUTES.staff.corReview} className="admin-attention-card__cta">
                    <span>Review now</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </article>

              {/* Overdue Share Card (fixed-height gauge, aligned bottom link) */}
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

              {/* Unpaid Fines Card (matching header, concise body, aligned bottom link) */}
              <article className="admin-attention-card">
                <div className="admin-attention-card__head">
                  <span className="admin-attention-card__label">
                    <CircleDollarSign size={15} aria-hidden="true" />
                    <span>Unpaid fines</span>
                  </span>
                  <span
                    className={`admin-attention-card__pill ${
                      unpaidBalance === 0
                        ? "admin-attention-card__pill--ok"
                        : "admin-attention-card__pill--warn"
                    }`}
                  >
                    {unpaidBalance === 0 ? "All settled" : "Outstanding"}
                  </span>
                </div>

                <div className="admin-attention-card__body">
                  <strong className="admin-attention-card__value">
                    <CountPeso value={unpaidBalance} />
                  </strong>
                  <p className="admin-attention-card__copy">
                    {unpaidBalance === 0
                      ? "No unpaid or partially paid student fines."
                      : "Unsettled balance across overdue, damaged, or lost books."}
                  </p>
                </div>

                <div className="admin-attention-card__footer">
                  <Link to={ROUTES.staff.fines} className="admin-attention-card__link">
                    <span>Review student fines</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            </div>
          </section>

          {/* LEVEL 2: Unified Circulation (Line | Heatmap) + Copies by Status */}
          <section className="admin-dash-zone" aria-label="Circulation and collection">
            <div className="admin-primary-grid">
              <ChartCard
                title="Circulation"
                subtitle="Loans issued and returns over the last 7 days."
                icon={Activity}
                accent="green"
                action={
                  <div className="admin-circulation-actions">
                    <Link to={ROUTES.staff.returns} className="admin-circulation-active-link">
                      <CountInt value={activeLoans} /> active
                    </Link>
                    <div className="admin-view-switch" role="tablist" aria-label="Circulation chart view">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={circulationView === "line"}
                        className={`admin-view-switch__btn${circulationView === "line" ? " is-active" : ""}`}
                        onClick={() => setCirculationView("line")}
                      >
                        Line
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={circulationView === "heatmap"}
                        className={`admin-view-switch__btn${circulationView === "heatmap" ? " is-active" : ""}`}
                        onClick={() => setCirculationView("heatmap")}
                      >
                        Heatmap
                      </button>
                    </div>
                  </div>
                }
              >
                {circulationView === "line" ? (
                  <AreaLineChart
                    data={activityDays}
                    selectedDay={selectedDay}
                    onSelectDay={setSelectedDay}
                    hideTable
                  />
                ) : (
                  <HeatStrip
                    days={activityDays}
                    selectedDay={selectedDay}
                    onSelectDay={setSelectedDay}
                    hideTable
                  />
                )}

                {activityDays.length > 0 && (
                  <details className="chart-accessible-data">
                    <summary>View activity data</summary>
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Date</th>
                          <th scope="col">Loans Issued</th>
                          <th scope="col">Returns</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activityDays.map((day) => (
                          <tr key={day.date}>
                            <th scope="row">{formatDate(day.date)}</th>
                            <td>{day.loansIssued}</td>
                            <td>{day.returns}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                )}
              </ChartCard>

              <ChartCard
                title="Copies by status"
                subtitle="Tap a status to inspect its share of the collection."
                icon={PieChart}
                accent="gold"
              >
                <DonutChart counts={d.copiesByStatus} />
              </ChartCard>
            </div>
          </section>

          {/* LEVEL 3: Editorial Secondary Sections on Page Canvas (Heading + Divider) */}
          <section className="admin-secondary-grid" aria-label="Popular titles and community">
            <div className="admin-editorial-section">
              <header className="admin-editorial-section__head">
                <h2>Most borrowed</h2>
                <p>Tap a title to view loan count and catalog link.</p>
              </header>
              <HBarList items={topBooksList} maxItems={5} />
            </div>

            <div className="admin-editorial-section">
              <header className="admin-editorial-section__head">
                <h2>Library community</h2>
                <p>{totalUsers.toLocaleString()} total accounts</p>
              </header>

              <div className="admin-community-split">
                <div className="admin-community-split__row">
                  <Link to={ROUTES.admin.users} className="admin-community-stat">
                    <span className="admin-community-stat__label">
                      <span className="admin-community-stat__dot admin-community-stat__dot--students" aria-hidden="true" />
                      <span>Students</span>
                    </span>
                    <strong className="admin-community-stat__val">
                      <CountInt value={students} />
                    </strong>
                    <span className="admin-community-stat__sub">{studentPct}% of accounts</span>
                  </Link>

                  <Link to={ROUTES.admin.librarians} className="admin-community-stat">
                    <span className="admin-community-stat__label">
                      <span className="admin-community-stat__dot admin-community-stat__dot--librarians" aria-hidden="true" />
                      <span>Librarians</span>
                    </span>
                    <strong className="admin-community-stat__val">
                      <CountInt value={librarians} />
                    </strong>
                    <span className="admin-community-stat__sub">{librarianPct}% of accounts</span>
                  </Link>
                </div>

                <div
                  className="admin-community-bar"
                  role="img"
                  aria-label={`Users split: ${students} students (${studentPct}%) and ${librarians} librarians (${librarianPct}%)`}
                >
                  <motion.div
                    className="admin-community-bar__seg admin-community-bar__seg--students"
                    style={{ width: `${studentPct}%`, transformOrigin: "left" }}
                    initial={reducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: reducedMotion ? 0 : 0.6, ease: [0.16, 1, 0.3, 1] }}
                  />
                  <motion.div
                    className="admin-community-bar__seg admin-community-bar__seg--librarians"
                    style={{ width: `${librarianPct}%`, transformOrigin: "left" }}
                    initial={reducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: reducedMotion ? 0 : 0.6, delay: reducedMotion ? 0 : 0.08, ease: [0.16, 1, 0.3, 1] }}
                  />
                </div>

                <div className="admin-quick-links-list">
                  <Link to={ROUTES.staff.returns} className="admin-quick-links-list__item">
                    <span>Active loans ({activeLoans.toLocaleString()})</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                  <Link to={`${ROUTES.staff.returns}?tab=returns`} className="admin-quick-links-list__item">
                    <span>Overdue loans ({overdueLoans.toLocaleString()})</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
