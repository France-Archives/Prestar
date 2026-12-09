import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Clock,
  Download,
  FileSpreadsheet,
  Minus,
  PieChart,
  Search,
  Undo2,
  Wallet,
} from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";
import CustomSelect from "@/components/forms/CustomSelect";
import BookCover from "@/features/books/components/BookCover";
import ErrorState from "@/components/feedback/ErrorState";
import Money from "@/components/data-display/Money";
import StatusBadge from "@/components/data-display/StatusBadge";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import Pagination from "@/components/data-display/Pagination";
import {
  AreaLineChart,
  CHART_COLORS,
  ChartCard,
  ChartEmpty,
  ChartError,
  ChartSkeleton,
  DonutChart,
  getOverdueSeverity,
} from "@/components/charts";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useCountUp } from "@/hooks/useCountUp";
import * as reportsService from "@/services/reportsService";
import type { BorrowingReportRow, FinesReportRow, OverdueReportRow } from "@/types";
import { statusLabel } from "@/utils/constants";
import { calendarDaysBetween, formatDate } from "@/utils/formatDate";
import { formatPeso } from "@/utils/formatCurrency";
import ReportsFilters from "../components/ReportsFilters";
import {
  buildActivityBuckets,
  guessReportGroup,
  isValidDateKey,
  isWithinRange,
  previousDateRange,
  rangeForPreset,
  type ActivityBucket,
  type DateRange,
  type ReportGroup,
  type ReportPreset,
} from "../utils/reportsModel";
import "./reports.css";

type Tab = "borrowing" | "overdue" | "fines";
type ReportRow = BorrowingReportRow | OverdueReportRow | FinesReportRow;
type SortValue = string | number;

interface TableColumn<T> {
  key: string;
  header: string;
  value: (row: T) => SortValue;
  csvValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
}

const BORROWING: TableColumn<BorrowingReportRow>[] = [
  {
    key: "studentName",
    header: "Student",
    value: (r) => `${r.studentName} ${r.studentNumber}`,
    csvValue: (r) => `${r.studentName} (${r.studentNumber})`,
    render: (r) => (
      <div className="return-student-cell">
        <strong>{r.studentName}</strong>
        <span className="subtle">{r.studentNumber}</span>
      </div>
    ),
  },
  { key: "bookTitle", header: "Book", value: (r) => r.bookTitle, render: (r) => r.bookTitle },
  { key: "borrowedAt", header: "Borrowed", value: (r) => r.borrowedAt, csvValue: (r) => formatDate(r.borrowedAt), render: (r) => formatDate(r.borrowedAt) },
  { key: "dueAt", header: "Due", value: (r) => r.dueAt ?? "", csvValue: (r) => formatDate(r.dueAt), render: (r) => formatDate(r.dueAt) },
  { key: "returnedAt", header: "Returned", value: (r) => r.returnedAt ?? "", csvValue: (r) => (r.returnedAt ? formatDate(r.returnedAt) : "—"), render: (r) => (r.returnedAt ? formatDate(r.returnedAt) : "—") },
  { key: "status", header: "Status", value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
];

const OVERDUE: TableColumn<OverdueReportRow>[] = [
  {
    key: "studentName",
    header: "Student",
    value: (r) => `${r.studentName} ${r.studentNumber}`,
    csvValue: (r) => `${r.studentName} (${r.studentNumber})`,
    render: (r) => (
      <div className="return-student-cell">
        <strong>{r.studentName}</strong>
        <span className="subtle">{r.studentNumber}</span>
      </div>
    ),
  },
  { key: "bookTitle", header: "Book", value: (r) => r.bookTitle, render: (r) => r.bookTitle },
  { key: "dueAt", header: "Due", value: (r) => r.dueAt, csvValue: (r) => formatDate(r.dueAt), render: (r) => formatDate(r.dueAt) },
  { key: "overdueDays", header: "Days overdue", value: (r) => r.overdueDays, render: (r) => r.overdueDays },
  { key: "restricted", header: "Restricted", value: (r) => (r.overdueDays > 3 ? 1 : 0), csvValue: (r) => (r.overdueDays > 3 ? "Yes" : "Grace period"), render: (r) => (r.overdueDays > 3 ? "Yes" : "Grace period") },
];

const FINES: TableColumn<FinesReportRow>[] = [
  {
    key: "studentName",
    header: "Student",
    value: (r) => `${r.studentName} ${r.studentNumber}`,
    csvValue: (r) => `${r.studentName} (${r.studentNumber})`,
    render: (r) => (
      <div className="return-student-cell">
        <strong>{r.studentName}</strong>
        <span className="subtle">{r.studentNumber}</span>
      </div>
    ),
  },
  { key: "fineType", header: "Type", value: (r) => r.fineType, csvValue: (r) => statusLabel(r.fineType), render: (r) => statusLabel(r.fineType) },
  { key: "amount", header: "Amount", value: (r) => r.amount, render: (r) => <Money value={r.amount} /> },
  { key: "paidAmount", header: "Paid", value: (r) => r.paidAmount, render: (r) => <Money value={r.paidAmount} /> },
  { key: "balance", header: "Balance", value: (r) => r.balance, render: (r) => <Money value={r.balance} /> },
  { key: "status", header: "Status", value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
  { key: "recordedAt", header: "Recorded", value: (r) => r.recordedAt, csvValue: (r) => formatDate(r.recordedAt), render: (r) => formatDate(r.recordedAt) },
];

function CountInt({ value }: { value: number }) {
  const { value: shown, ref } = useCountUp<HTMLSpanElement>(Math.max(0, value), 750);
  return <span ref={ref}>{Math.round(shown).toLocaleString()}</span>;
}

function escapeCsvCell(value: string | number): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv<T>(filename: string, columns: TableColumn<T>[], rows: T[]) {
  const header = columns.map((c) => escapeCsvCell(c.header)).join(",");
  const body = rows.map((row) =>
    columns.map((c) => escapeCsvCell(c.csvValue ? c.csvValue(row) : c.value(row))).join(","),
  );
  const blob = new Blob([[header, ...body].join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function ReportTable<T extends ReportRow>({
  rows,
  columns,
  rowKey,
  search,
  onReset,
  onSortedRows,
}: {
  rows: T[];
  columns: TableColumn<T>[];
  rowKey: (row: T) => string;
  search: string;
  onReset: () => void;
  onSortedRows?: (sorted: T[]) => void;
}) {
  const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" }>(() => {
    const dateColumn = columns.find((column) => ["borrowedAt", "dueAt", "recordedAt"].includes(column.key));
    return { key: dateColumn?.key ?? columns[0]?.key ?? "", direction: dateColumn ? "desc" : "asc" };
  });
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const matched = term
      ? rows.filter((row) => {
          const values = "bookTitle" in row
            ? [row.studentName, row.studentNumber, row.bookTitle]
            : [row.studentName, row.studentNumber, "fineType" in row ? row.fineType : ""];
          return values.join(" ").toLocaleLowerCase().includes(term);
        })
      : rows;
    const column = columns.find((item) => item.key === sort.key);
    if (!column) return matched;
    return [...matched].sort((a, b) => {
      const left = column.value(a);
      const right = column.value(b);
      const result = typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
      return sort.direction === "asc" ? result : -result;
    });
  }, [columns, rows, search, sort]);

  useEffect(() => {
    onSortedRows?.(filtered);
  }, [filtered, onSortedRows]);

  const totalPages = Math.ceil(filtered.length / pageSize);
  const activePage = Math.min(page, Math.max(1, totalPages));
  const pageRows = filtered.slice((activePage - 1) * pageSize, activePage * pageSize);

  useEffect(() => setPage(1), [search, rows]);

  if (!filtered.length) {
    return (
      <div className="reports-no-records">
        <p>{search.trim() ? "No matching records." : "No records for this period."}</p>
        <button type="button" onClick={onReset}>Reset range to Last 30 days</button>
      </div>
    );
  }

  return (
    <>
      <div className="table-wrap reports-table-wrap">
        <table className="table reports-table">
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort.key === column.key;
                const sortOrder = active ? (sort.direction === "asc" ? "ascending" : "descending") : "none";
                return (
                  <th key={column.key} scope="col" aria-sort={sortOrder}>
                    <button
                      type="button"
                      onClick={() => {
                        setSort((current) => ({
                          key: column.key,
                          direction: current.key === column.key && current.direction === "asc" ? "desc" : "asc",
                        }));
                        setPage(1);
                      }}
                    >
                      {column.header}
                      <span aria-hidden="true">{active ? (sort.direction === "asc" ? " ↑" : " ↓") : " ↕"}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    data-label={column.header}
                    data-primary={column.key === "studentName" || undefined}
                    data-status={column.key === "status" || undefined}
                    data-nowrap={["borrowedAt", "dueAt", "returnedAt", "recordedAt", "status", "amount", "paidAmount", "balance"].includes(column.key) || undefined}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={activePage}
        totalPages={totalPages}
        from={(activePage - 1) * pageSize + 1}
        to={Math.min(activePage * pageSize, filtered.length)}
        total={filtered.length}
        onPrev={() => setPage((current) => Math.max(1, current - 1))}
        onNext={() => setPage((current) => Math.min(totalPages, current + 1))}
        onPageChange={setPage}
      />
    </>
  );
}

function parseUrlState(params: URLSearchParams): { range: DateRange; preset: ReportPreset; group: ReportGroup; tab: Tab } {
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const range = from || to ? { from, to } : rangeForPreset("last30");
  const preset: ReportPreset = from || to ? "custom" : "last30";
  const requestedGroup = params.get("group");
  const group = requestedGroup === "daily" || requestedGroup === "weekly" || requestedGroup === "monthly" || requestedGroup === "yearly"
    ? requestedGroup
    : guessReportGroup(range);
  const requestedTab = params.get("tab");
  const tab: Tab = requestedTab === "overdue" || requestedTab === "fines" ? requestedTab : "borrowing";
  return { range, preset, group, tab };
}

function makeQuery(range: DateRange, group: ReportGroup, tab: Tab) {
  const params = new URLSearchParams();
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  params.set("group", group);
  params.set("tab", tab);
  return params;
}

function periodDescription(range: DateRange) {
  return range.from && range.to ? `${formatDate(range.from)} – ${formatDate(range.to)} · Asia/Manila` : "Select a date range to review library activity.";
}

function deltaSummary(current: number, previous: number) {
  const difference = current - previous;
  const Icon = difference > 0 ? ArrowUpRight : difference < 0 ? ArrowDownRight : Minus;
  const changeText = previous === 0
    ? difference === 0 ? "Same as prev. period" : `${difference > 0 ? "+" : ""}${difference.toLocaleString()} vs prev.`
    : `${difference > 0 ? "+" : ""}${Math.round((difference / previous) * 100)}% vs prev.`;
  return <span className="reports-kpi__delta"><Icon size={13} aria-hidden="true" />{changeText}</span>;
}

function countStatuses(rows: BorrowingReportRow[], overdueRows: OverdueReportRow[]) {
  const overdueIds = new Set(overdueRows.map((row) => row.loanId));
  const counts = { borrowed: 0, returned: 0, overdue: 0, lost: 0, reserved: 0 };
  rows.forEach((row) => {
    const status = row.status.toUpperCase();
    if (overdueIds.has(row.loanId) || status.includes("OVERDUE")) counts.overdue += 1;
    else if (status.includes("LOST")) counts.lost += 1;
    else if (status.includes("RESERVED")) counts.reserved += 1;
    else if (row.returnedAt || status.includes("RETURN")) counts.returned += 1;
    else counts.borrowed += 1;
  });
  return [
    { key: "borrowed", label: "Borrowed", count: counts.borrowed, color: CHART_COLORS.forest, route: ROUTES.staff.returns },
    { key: "returned", label: "Returned", count: counts.returned, color: CHART_COLORS.teal, route: ROUTES.staff.returns },
    { key: "overdue", label: "Overdue", count: counts.overdue, color: CHART_COLORS.amber, route: ROUTES.staff.returns },
    { key: "lost", label: "Lost", count: counts.lost, color: CHART_COLORS.brick, route: `${ROUTES.staff.books}?tab=maintenance` },
    { key: "reserved", label: "Reserved", count: counts.reserved, color: CHART_COLORS.green, route: `${ROUTES.staff.requests}?tab=release` },
  ];
}

function rowDateInRange(value: string | null | undefined, range: DateRange) {
  return isWithinRange(value, range);
}

function changeRangeLength(range: DateRange) {
  return isValidDateKey(range.from) && isValidDateKey(range.to) && range.to >= range.from
    ? calendarDaysBetween(range.from, range.to) + 1
    : 1;
}

function humanDateRangeError(range: DateRange) {
  if ((range.from && !isValidDateKey(range.from)) || (range.to && !isValidDateKey(range.to))) {
    return "Enter valid From and To dates.";
  }
  if (range.from && range.to && range.to < range.from) return "To date must be the same as or later than From date.";
  return null;
}

function sampleSparkBars(buckets: ActivityBucket[], key: "loansIssued" | "returns", maxBars = 12): number[] {
  if (buckets.length === 0) return [];
  if (buckets.length <= maxBars) return buckets.map((b) => Math.max(0, b[key]));
  const step = buckets.length / maxBars;
  const sampled: number[] = [];
  for (let i = 0; i < maxBars; i += 1) {
    const start = Math.floor(i * step);
    const end = Math.min(buckets.length, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += Math.max(0, buckets[j][key]);
    sampled.push(sum);
  }
  return sampled;
}

export default function ReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const reducedMotion = Boolean(useReducedMotion());
  const initial = parseUrlState(searchParams);
  const [range, setRange] = useState(initial.range);
  const [preset, setPreset] = useState(initial.preset);
  const [group, setGroup] = useState<ReportGroup>(initial.group);
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [search, setSearch] = useState("");
  const [rankingLimit, setRankingLimit] = useState(5);
  const [exportRows, setExportRows] = useState<ReportRow[]>([]);
  const validRange = !!range.from && !!range.to && !humanDateRangeError(range);
  const rangeError = humanDateRangeError(range);

  const reportData = useAsync(async () => {
    const [borrowing, overdue, fines] = await Promise.all([
      reportsService.getBorrowingReport(),
      reportsService.getOverdueReport(),
      reportsService.getFinesReport(),
    ]);
    return { borrowing, overdue, fines };
  }, []);

  const ranking = useAsync(
    () => (validRange ? reportsService.getPopularBooks({ from: range.from, to: range.to, limit: rankingLimit }) : Promise.resolve([])),
    [rankingLimit, validRange, range.from, range.to],
  );

  const allData = reportData.data;
  const maxRankingCount = Math.max(1, ...(ranking.data ?? []).map((item) => item.loanCount));

  useEffect(() => {
    if (location.hash === "#most-borrowed") {
      document.getElementById("most-borrowed")?.scrollIntoView({ block: "start" });
    }
  }, [location.hash]);

  useEffect(() => {
    const parsed = parseUrlState(searchParams);
    setRange(parsed.range);
    setPreset(parsed.preset);
    setGroup(parsed.group);
    setTab(parsed.tab);
  }, [searchParams]);

  const updateUrl = (nextRange: DateRange, nextGroup: ReportGroup, nextTab: Tab, replace = false) => {
    setSearchParams(makeQuery(nextRange, nextGroup, nextTab), { replace });
  };

  const onPresetChange = (nextPreset: ReportPreset) => {
    const nextRange = nextPreset === "custom" ? range : rangeForPreset(nextPreset);
    const nextGroup = nextPreset === "custom" ? group : guessReportGroup(nextRange);
    setPreset(nextPreset);
    setRange(nextRange);
    setGroup(nextGroup);
    updateUrl(nextRange, nextGroup, tab);
  };

  const onRangeChange = (nextRange: DateRange) => {
    const nextGroup = guessReportGroup(nextRange);
    setPreset("custom");
    setRange(nextRange);
    setGroup(nextGroup);
    updateUrl(nextRange, nextGroup, tab, true);
  };

  const onGroupChange = (nextGroup: ReportGroup) => {
    setGroup(nextGroup);
    updateUrl(range, nextGroup, tab);
  };

  const onTabChange = (nextTab: Tab) => {
    setTab(nextTab);
    updateUrl(range, group, nextTab);
  };

  const currentBorrowing = useMemo(() => (allData?.borrowing ?? []).filter((row) => rowDateInRange(row.borrowedAt, range)), [allData, range]);
  const previousRange = previousDateRange(range);
  const previousBorrowing = useMemo(() => (allData?.borrowing ?? []).filter((row) => rowDateInRange(row.borrowedAt, previousRange)), [allData, previousRange]);
  const currentOverdue = useMemo(() => (allData?.overdue ?? []).filter((row) => rowDateInRange(row.dueAt, range)), [allData, range]);
  const previousOverdue = useMemo(() => (allData?.overdue ?? []).filter((row) => rowDateInRange(row.dueAt, previousRange)), [allData, previousRange]);
  const currentFines = useMemo(() => (allData?.fines ?? []).filter((row) => rowDateInRange(row.recordedAt, range)), [allData, range]);
  const previousFines = useMemo(() => (allData?.fines ?? []).filter((row) => rowDateInRange(row.recordedAt, previousRange)), [allData, previousRange]);
  const currentReturns = (allData?.borrowing ?? []).filter((row) => rowDateInRange(row.returnedAt, range)).length;
  const previousReturns = (allData?.borrowing ?? []).filter((row) => rowDateInRange(row.returnedAt, previousRange)).length;
  const currentFineTotal = currentFines.reduce((sum, row) => sum + row.amount, 0);
  const previousFineTotal = previousFines.reduce((sum, row) => sum + row.amount, 0);
  const currentFinePaid = currentFines.reduce((sum, row) => sum + row.paidAmount, 0);
  const currentFineBalance = currentFines.reduce((sum, row) => sum + row.balance, 0);

  const activity: ActivityBucket[] = useMemo(() => buildActivityBuckets(allData?.borrowing ?? [], range, group), [allData, range, group]);
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null);
  useEffect(() => setSelectedBucket(null), [activity]);
  const statuses = useMemo(() => countStatuses(currentBorrowing, currentOverdue), [currentBorrowing, currentOverdue]);
  const allPeriodRows = currentBorrowing.length + currentOverdue.length + currentFines.length;
  const titleDescription = validRange ? `Library activity for ${periodDescription(range)}.` : "Reports for the selected period.";
  const defaultRange = rangeForPreset("last30");
  const canClear = preset !== "last30" || range.from !== defaultRange.from || range.to !== defaultRange.to;
  const rangeDays = changeRangeLength(range);
  const searchPlaceholder = tab === "fines" ? "Search student or fine type" : "Search student or book";

  // Mini-chart data for KPI cards
  const issuedBars = useMemo(() => sampleSparkBars(activity, "loansIssued"), [activity]);
  const maxIssuedBar = Math.max(1, ...issuedBars);
  const returnBars = useMemo(() => sampleSparkBars(activity, "returns"), [activity]);
  const maxReturnBar = Math.max(1, ...returnBars);
  const overdueRatio = currentBorrowing.length > 0 ? Math.min(1, currentOverdue.length / currentBorrowing.length) : 0;
  const overduePct = Math.round(overdueRatio * 100);
  const overdueSeverity = currentOverdue.length === 0 ? { color: CHART_COLORS.green, label: "All clear" } : getOverdueSeverity(overdueRatio);
  const gaugeArcLen = Math.PI * 34;
  const finePaidPct = currentFineTotal > 0 ? Math.round((currentFinePaid / currentFineTotal) * 100) : 0;

  const handleExport = () => {
    const suffix = validRange ? `${range.from}_to_${range.to}` : "all";
    if (tab === "borrowing") {
      downloadCsv(`prestar-borrowing-${suffix}.csv`, BORROWING, (exportRows.length ? exportRows : currentBorrowing) as BorrowingReportRow[]);
    } else if (tab === "overdue") {
      downloadCsv(`prestar-overdue-${suffix}.csv`, OVERDUE, (exportRows.length ? exportRows : currentOverdue) as OverdueReportRow[]);
    } else {
      downloadCsv(`prestar-fines-${suffix}.csv`, FINES, (exportRows.length ? exportRows : currentFines) as FinesReportRow[]);
    }
  };

  const activeTabCount = tab === "borrowing" ? currentBorrowing.length : tab === "overdue" ? currentOverdue.length : currentFines.length;

  return (
    <div className="page admin-reports">
      <PageHero
        title="Reports"
        description={titleDescription}
        compact
      />

      <ReportsFilters
        range={range}
        preset={preset}
        group={group}
        onRangeChange={onRangeChange}
        onPresetChange={onPresetChange}
        onGroupChange={onGroupChange}
        canClear={canClear}
        rangeError={rangeError}
        rangeDays={rangeDays}
      />

      {reportData.loading && !allData ? (
        <div className="reports-dash" role="status" aria-label="Loading reports">
          <div className="reports-kpi-grid">
            <ChartSkeleton height={154} />
            <ChartSkeleton height={154} />
            <ChartSkeleton height={154} />
            <ChartSkeleton height={154} />
          </div>
          <div className="reports-split-grid">
            <ChartSkeleton height={300} />
            <ChartSkeleton height={300} />
          </div>
          <ChartSkeleton height={240} />
        </div>
      ) : reportData.error || !allData ? (
        <ErrorState message={reportData.error ?? "Could not load the reports."} onRetry={() => void reportData.reload()} />
      ) : !validRange ? (
        <p className="reports-range-prompt">Choose a valid date range to show report data.</p>
      ) : (
        <div className="reports-dash">
          {/* 1. 4 KPI cards with mini charts */}
          <section className="reports-kpi-grid" aria-label="Selected-period summary">
            {/* Loans issued */}
            <article className="reports-kpi-card">
              <div className="reports-kpi-card__head">
                <span className="reports-kpi-card__label">
                  <span className="reports-kpi-card__icon" aria-hidden="true">
                    <BookOpen size={15} strokeWidth={2} />
                  </span>
                  <span>Loans issued</span>
                </span>
              </div>
              <div className="reports-kpi-card__num-row">
                <strong className="reports-kpi-card__value">
                  <CountInt value={currentBorrowing.length} />
                </strong>
                {deltaSummary(currentBorrowing.length, previousBorrowing.length)}
              </div>
              <div className="reports-kpi-mini" aria-hidden="true">
                {currentBorrowing.length === 0 ? (
                  <span className="reports-kpi-mini__empty">No loans in range</span>
                ) : (
                  <div className="reports-mini-bars">
                    {issuedBars.map((val, i) => (
                      <span key={i} className="reports-mini-bars__col">
                        <motion.span
                          className="reports-mini-bars__fill reports-mini-bars__fill--forest"
                          initial={reducedMotion ? false : { height: 0 }}
                          animate={{ height: val > 0 ? `${Math.max(14, Math.round((val / maxIssuedBar) * 100))}%` : "3px" }}
                          transition={{ duration: reducedMotion ? 0 : 0.4, delay: reducedMotion ? 0 : i * 0.025 }}
                        />
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </article>

            {/* Returns */}
            <article className="reports-kpi-card">
              <div className="reports-kpi-card__head">
                <span className="reports-kpi-card__label">
                  <span className="reports-kpi-card__icon" aria-hidden="true">
                    <Undo2 size={15} strokeWidth={2} />
                  </span>
                  <span>Returns</span>
                </span>
              </div>
              <div className="reports-kpi-card__num-row">
                <strong className="reports-kpi-card__value">
                  <CountInt value={currentReturns} />
                </strong>
                {deltaSummary(currentReturns, previousReturns)}
              </div>
              <div className="reports-kpi-mini" aria-hidden="true">
                {currentReturns === 0 ? (
                  <span className="reports-kpi-mini__empty">No returns in range</span>
                ) : (
                  <div className="reports-mini-bars">
                    {returnBars.map((val, i) => (
                      <span key={i} className="reports-mini-bars__col">
                        <motion.span
                          className="reports-mini-bars__fill reports-mini-bars__fill--amber"
                          initial={reducedMotion ? false : { height: 0 }}
                          animate={{ height: val > 0 ? `${Math.max(14, Math.round((val / maxReturnBar) * 100))}%` : "3px" }}
                          transition={{ duration: reducedMotion ? 0 : 0.4, delay: reducedMotion ? 0 : i * 0.025 }}
                        />
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </article>

            {/* Overdue */}
            <article className="reports-kpi-card">
              <div className="reports-kpi-card__head">
                <span className="reports-kpi-card__label">
                  <span className="reports-kpi-card__icon" aria-hidden="true">
                    <Clock size={15} strokeWidth={2} />
                  </span>
                  <span>Overdue</span>
                </span>
              </div>
              <div className="reports-kpi-card__num-row">
                <strong className="reports-kpi-card__value">
                  <CountInt value={currentOverdue.length} />
                </strong>
                {deltaSummary(currentOverdue.length, previousOverdue.length)}
              </div>
              <div className="reports-kpi-mini reports-kpi-mini--gauge" aria-hidden="true">
                <svg viewBox="0 0 96 52" width={88} height={46}>
                  <path d="M 14 44 A 34 34 0 0 1 82 44" fill="none" stroke="var(--color-line-soft)" strokeWidth="8" strokeLinecap="round" />
                  <motion.path
                    d="M 14 44 A 34 34 0 0 1 82 44"
                    fill="none"
                    stroke={overdueSeverity.color}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${gaugeArcLen} ${gaugeArcLen}`}
                    initial={reducedMotion ? false : { strokeDashoffset: gaugeArcLen }}
                    animate={{ strokeDashoffset: gaugeArcLen * (1 - overdueRatio) }}
                    transition={{ duration: reducedMotion ? 0 : 0.6 }}
                  />
                  <text x="48" y="40" textAnchor="middle" fill={CHART_COLORS.forestDeep} className="reports-mini-gauge__pct">
                    {overduePct}%
                  </text>
                </svg>
                <span className="reports-mini-gauge__note">{overdueSeverity.label}</span>
              </div>
            </article>

            {/* Fines */}
            <article className="reports-kpi-card">
              <div className="reports-kpi-card__head">
                <span className="reports-kpi-card__label">
                  <span className="reports-kpi-card__icon" aria-hidden="true">
                    <Wallet size={15} strokeWidth={2} />
                  </span>
                  <span>Fines</span>
                </span>
                <span className="reports-kpi-card__subcount">
                  {currentFines.length === 1 ? "1 fine" : `${currentFines.length.toLocaleString()} fines`}
                </span>
              </div>
              <div className="reports-kpi-card__num-row">
                <strong className="reports-kpi-card__value reports-kpi-card__value--money">
                  {formatPeso(currentFineTotal)}
                </strong>
                {deltaSummary(currentFineTotal, previousFineTotal)}
              </div>
              <div className="reports-kpi-mini" aria-hidden="true">
                {currentFineTotal === 0 ? (
                  <span className="reports-kpi-mini__empty">No fines assessed</span>
                ) : (
                  <div className="reports-mini-progress">
                    <div className="reports-mini-progress__track">
                      <motion.span
                        className="reports-mini-progress__fill"
                        initial={reducedMotion ? false : { width: 0 }}
                        animate={{ width: `${finePaidPct}%` }}
                        transition={{ duration: reducedMotion ? 0 : 0.5 }}
                      />
                    </div>
                    <div className="reports-mini-progress__meta">
                      <span>Paid {formatPeso(currentFinePaid)}</span>
                      <span>Bal. {formatPeso(currentFineBalance)}</span>
                    </div>
                  </div>
                )}
              </div>
            </article>
          </section>

          {/* 2. Activity LINE chart + Status DONUT */}
          <section className="reports-split-grid" aria-label="Activity and status breakdown">
            <ChartCard
              title="Library activity"
              subtitle={`${group[0].toUpperCase()}${group.slice(1)} totals for loans issued and returns.`}
              icon={Activity}
              accent="green"
            >
              <AreaLineChart
                data={activity}
                selectedDay={selectedBucket}
                onSelectDay={setSelectedBucket}
                periodLabel="in period"
                emptyOnZero
                emptyMessage="No loans issued or returned in this period."
              />
            </ChartCard>

            <ChartCard
              title="Loans by status"
              subtitle="Current status of loans issued during this range."
              icon={PieChart}
              accent="gold"
            >
              <DonutChart
                items={statuses}
                caption="loans"
                unitLabel="loans"
                ariaLabel="Loans by status"
                emptyMessage="No loans issued in this period."
              />
            </ChartCard>
          </section>

          {/* 3. Most borrowed BAR chart (with covers) */}
          <div id="most-borrowed">
            <ChartCard
              title="Most borrowed"
              subtitle="Loans issued in the selected period (borrowed, returned, or lost)."
              icon={BarChart3}
              accent="gold"
              action={
                <div className="reports-ranking__limit">
                  <span>Show</span>
                  <CustomSelect
                    className="reports-ranking__select"
                    ariaLabel="Number of most borrowed books"
                    value={rankingLimit}
                    onChange={(next) => setRankingLimit(Number(next))}
                  >
                    {[5, 10, 25, 50].map((limit) => (
                      <option key={limit} value={limit}>Top {limit}</option>
                    ))}
                  </CustomSelect>
                </div>
              }
            >
              {ranking.loading && !ranking.data ? (
                <ChartSkeleton height={180} />
              ) : ranking.error && !ranking.data ? (
                <ChartError message={ranking.error} onRetry={() => void ranking.reload()} />
              ) : !ranking.data?.length ? (
                <ChartEmpty message="No books were borrowed in this period." />
              ) : (
                <ol className="reports-ranking__list">
                  {ranking.data.map((book, index) => {
                    const widthPct = Math.max(8, Math.round((book.loanCount / maxRankingCount) * 100));
                    const countLabel = book.loanCount === 1
                      ? "1 loan"
                      : `${book.loanCount.toLocaleString()} loans`;
                    return (
                      <li className="reports-ranking__row" key={book.bookId}>
                        <span className="reports-ranking__rank" aria-label={`Rank ${index + 1}`}>
                          {index + 1}
                        </span>
                        <BookCover
                          src={book.coverImageUrl ?? null}
                          title={book.title}
                          className="reports-ranking__cover"
                        />
                        <div className="reports-ranking__details">
                          <span className="reports-ranking__title" title={book.title}>
                            {book.title}
                          </span>
                          <div className="reports-ranking__bar" aria-hidden="true">
                            <motion.span
                              initial={reducedMotion ? false : { width: 0 }}
                              animate={{ width: `${widthPct}%` }}
                              transition={{ duration: reducedMotion ? 0 : 0.45, delay: reducedMotion ? 0 : index * 0.04 }}
                            />
                          </div>
                        </div>
                        <span className="reports-ranking__count">{countLabel}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </ChartCard>
          </div>

          {/* 4. Report records table with tabs, sorting, and CSV export */}
          <ChartCard
            title="Report records"
            subtitle={`${allPeriodRows === 1 ? "1 record" : `${allPeriodRows.toLocaleString()} records`} across all report categories.`}
            icon={FileSpreadsheet}
            accent="green"
            className="reports-records-card"
            action={
              <button
                type="button"
                className="btn btn-secondary btn-sm reports-export-btn"
                onClick={handleExport}
                disabled={activeTabCount === 0}
              >
                <Download size={14} aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            }
          >
            <div className="reports-records-toolbar">
              <Tabs<Tab>
                tabs={[
                  { key: "borrowing", label: "Borrowing", count: currentBorrowing.length },
                  { key: "overdue", label: "Overdue", count: currentOverdue.length },
                  { key: "fines", label: "Fines", count: currentFines.length },
                ]}
                active={tab}
                onChange={onTabChange}
                ariaLabel="Report record categories"
                idPrefix="admin-reports"
              />
              <label className="staff-search-field reports-search-field">
                <Search size={15} aria-hidden="true" />
                <span className="sr-only">Search records</span>
                <input
                  type="search"
                  className="input"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={searchPlaceholder}
                />
              </label>
            </div>

            <div className="staff-white-table-card reports-table-card" aria-live="polite">
              {allPeriodRows === 0 ? (
                <div className="reports-no-records">
                  <p>No records for this period.</p>
                  <button type="button" onClick={() => onPresetChange("last30")}>
                    Reset range to Last 30 days
                  </button>
                </div>
              ) : (
                <>
                  {tab === "borrowing" && (
                    <ReportTable
                      rows={currentBorrowing}
                      columns={BORROWING}
                      rowKey={(row) => row.loanId}
                      search={search}
                      onReset={() => onPresetChange("last30")}
                      onSortedRows={setExportRows}
                    />
                  )}
                  {tab === "overdue" && (
                    <ReportTable
                      rows={currentOverdue}
                      columns={OVERDUE}
                      rowKey={(row) => row.loanId}
                      search={search}
                      onReset={() => onPresetChange("last30")}
                      onSortedRows={setExportRows}
                    />
                  )}
                  {tab === "fines" && (
                    <ReportTable
                      rows={currentFines}
                      columns={FINES}
                      rowKey={(row) => row.fineId}
                      search={search}
                      onReset={() => onPresetChange("last30")}
                      onSortedRows={setExportRows}
                    />
                  )}
                </>
              )}
            </div>
          </ChartCard>
        </div>
      )}
    </div>
  );
}
