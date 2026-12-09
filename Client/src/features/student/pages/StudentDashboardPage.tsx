import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertOctagon, AlertTriangle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import { TIME_ZONE } from "@/utils/constants";
import { daysUntil, formatDate } from "@/utils/formatDate";
import * as booksService from "@/services/booksService";
import * as borrowingService from "@/services/borrowingService";
import * as reportsService from "@/services/reportsService";
import BookGrid, { fillShelfToTarget } from "@/features/books/components/BookGrid";
import { useShelfLayout } from "@/features/books/components/BookShelf";
import PageHero from "@/components/layout/PageHero";
import DeskCodeButton from "../components/DeskCodeButton";
import RecommendedBooks from "../components/RecommendedBooks";
import "@/components/feedback/AttentionBanner.css";

const S = ROUTES.student;
const SCROLL_SHELF_TARGET = 24;
const BROWSE_SHELF_LIMIT = 28;
const CATALOG_FETCH_SIZE = 40;

interface SlimAlertItem {
  id: string;
  level: "urgent" | "warning";
  text: string;
  actionLabel: string;
  actionTo: string;
}

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, hour: "numeric", hour12: false }).format(new Date())) % 24;
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Section({ title, note, action, children }: { title: string; note?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="dash-section">
      <header className="dash-head">
        <div>
          <h2>{title}</h2>
          {note && <p className="subtle">{note}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export default function StudentDashboardPage() {
  const { user, interests, interestsStatus, interestsVersion } = useAuth();
  const reducedMotion = Boolean(useReducedMotion());
  const [shelfHostEl, setShelfHostEl] = useState<HTMLDivElement | null>(null);
  const { perRow } = useShelfLayout(shelfHostEl);
  const interestsKey = (interests ?? []).map((i) => i.id).sort().join(",");
  const interestsReady = interestsStatus !== "loading";
  const dash = useAsync(
    () => reportsService.getStudentDashboard(),
    [interestsKey, interestsVersion],
    interestsReady,
  );
  // Titles and pickup deadlines for books held at the desk (the dashboard summary only has ids).
  const requests = useAsync(() => borrowingService.listMyBorrowingRequests({ status: "APPROVED" }), []);
  // Request enough real books once to supply scrollable ~24-28 book shelves without re-fetching on scroll or sidebar toggle.
  const catalog = useAsync(
    () => booksService.listBooks({ pageSize: CATALOG_FETCH_SIZE }),
    [],
  );

  if ((dash.loading || !interestsReady) && !dash.data) return <div className="page"><LoadingState rows={4} /></div>;
  if (dash.error && !dash.data) {
    return <div className="page"><ErrorState message={dash.error} onRetry={() => void dash.reload()} /></div>;
  }
  if (!dash.data) {
    return <div className="page"><ErrorState message="Could not load the dashboard." onRetry={() => void dash.reload()} /></div>;
  }

  const d = dash.data;
  const firstName = user?.displayName.split(" ")[0] ?? "";
  const pickups = requests.data ?? [];
  const activeLoans = d.activeLoans.filter((l) => l.status === "ACTIVE");
  const overdueLoans = activeLoans.filter((l) => daysUntil(l.dueAt) < 0);
  const dueSoonLoans = activeLoans
    .filter((l) => {
      const left = daysUntil(l.dueAt);
      return left >= 0 && left <= 2;
    })
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  const offeredCount = d.reservations.filter((r) => r.status === "OFFERED").length;
  const expiredResCount = d.reservations.filter((r) => r.status === "EXPIRED").length;

  // Build real-data-only slim banners, ordered most urgent (red) first, then warning (gold).
  const alerts: SlimAlertItem[] = [];

  if (d.accountStatus === "SUSPENDED" || d.accountStatus === "DISABLED") {
    alerts.push({
      id: "account-restricted",
      level: "urgent",
      text: d.accountStatus === "SUSPENDED"
        ? "Your account is suspended. New borrowing is paused."
        : "Your account is disabled.",
      actionLabel: "View profile",
      actionTo: S.profile,
    });
  }

  if (overdueLoans.length > 0) {
    alerts.push({
      id: "overdue-loans",
      level: "urgent",
      text: overdueLoans.length === 1
        ? `${overdueLoans[0].bookTitle} is overdue. Return it at the library desk.`
        : `${overdueLoans.length} books are overdue. Return them at the library desk.`,
      actionLabel: "Return book",
      actionTo: `${S.borrowings}?tab=loans`,
    });
  }

  if (d.cor.status === "EXPIRED" || d.cor.status === "REJECTED" || d.cor.status === "MISSING") {
    alerts.push({
      id: "cor-required",
      level: "urgent",
      text: d.cor.status === "EXPIRED"
        ? "Your COR has expired. Upload a current-term COR to borrow."
        : d.cor.status === "REJECTED"
          ? "Your COR was rejected. Upload a corrected COR."
          : "Submit your COR for this term to start borrowing.",
      actionLabel: "Update COR",
      actionTo: S.uploadCor,
    });
  }

  if (expiredResCount > 0) {
    alerts.push({
      id: "expired-reservations",
      level: "urgent",
      text: expiredResCount === 1
        ? "1 reservation hold has expired."
        : `${expiredResCount} reservation holds have expired.`,
      actionLabel: "View waiting list",
      actionTo: `${S.borrowings}?tab=waiting`,
    });
  }

  if (pickups.length > 0) {
    const deadlines = pickups
      .map((p) => p.pickupDeadline)
      .filter((dt): dt is string => Boolean(dt))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    const deadlineText = deadlines[0] ? ` Pick up by ${formatDate(deadlines[0])}.` : "";
    alerts.push({
      id: "ready-for-pickup",
      level: "warning",
      text: pickups.length === 1
        ? `${pickups[0].bookTitle} is ready for pickup.${pickups[0].pickupDeadline ? ` Pick up by ${formatDate(pickups[0].pickupDeadline)}.` : ""}`
        : `${pickups.length} books are waiting for pickup.${deadlineText}`,
      actionLabel: "View requests",
      actionTo: `${S.borrowings}?tab=requests`,
    });
  }

  if (dueSoonLoans.length > 0) {
    const soonest = dueSoonLoans[0];
    const left = daysUntil(soonest.dueAt);
    alerts.push({
      id: "due-soon",
      level: "warning",
      text: dueSoonLoans.length === 1
        ? `${soonest.bookTitle} is due ${left === 0 ? "today" : `on ${formatDate(soonest.dueAt)}`}.`
        : `${dueSoonLoans.length} books are due soon (earliest ${formatDate(soonest.dueAt)}).`,
      actionLabel: "View loans",
      actionTo: `${S.borrowings}?tab=loans`,
    });
  }

  if (offeredCount > 0) {
    alerts.push({
      id: "offered-reservations",
      level: "warning",
      text: offeredCount === 1
        ? "1 reserved book is held for you."
        : `${offeredCount} reserved books are held for you.`,
      actionLabel: "View waiting list",
      actionTo: `${S.borrowings}?tab=waiting`,
    });
  }

  if (d.accountStatus === "PENDING_VERIFICATION") {
    alerts.push({
      id: "verify-email",
      level: "warning",
      text: "Verify your email address to activate borrowing.",
      actionLabel: "Verify email",
      actionTo: ROUTES.verificationPending,
    });
  }

  const visibleAlerts = alerts.slice(0, 2);
  const overflowCount = Math.max(0, alerts.length - visibleAlerts.length);

  const books = catalog.data?.data ?? [];
  const byId = new Map(books.map((b) => [b.id, b] as const));
  const popular = d.mostBorrowed.flatMap((p) => {
    const book = p.book ?? byId.get(p.bookId);
    return book ? [{ book, loans: p.loanCount }] : [];
  });
  const popularBooks = popular.map((p) => p.book);
  const mostBorrowedShelf = fillShelfToTarget(popularBooks, books, Math.max(perRow, SCROLL_SHELF_TARGET));
  const popularMeta = Object.fromEntries(popular.map(({ book, loans }) => [book.id, <span key={book.id} className="book-card__stat">{loans} {loans === 1 ? "loan" : "loans"}</span>]));
  const browseBooks = books.slice(0, Math.max(perRow, BROWSE_SHELF_LIMIT));

  return (
    <div className="page">
      <PageHero
        eyebrow="Student library"
        title={`${greeting()}, ${firstName}.`}
        description="Find your next book to borrow."
        actions={
          <>
            <Link to={S.books} className="btn btn-primary">Browse the catalog</Link>
            <DeskCodeButton className="btn btn-secondary" />
          </>
        }
      />

      {visibleAlerts.length > 0 && (
        <div className="slim-alert-stack" aria-label="Account notices">
          {visibleAlerts.map((item, idx) => {
            const Icon = item.level === "urgent" ? AlertOctagon : AlertTriangle;
            const showOverflow = idx === visibleAlerts.length - 1 && overflowCount > 0;
            return (
              <motion.div
                key={item.id}
                role={item.level === "urgent" ? "alert" : "status"}
                className={`slim-alert slim-alert--${item.level}`}
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              >
                <span className="slim-alert__icon" aria-hidden="true">
                  <Icon size={17} strokeWidth={2.1} />
                </span>
                <p className="slim-alert__text">{item.text}</p>
                <div className="slim-alert__links">
                  <Link to={item.actionTo} className="slim-alert__action">
                    {item.actionLabel}
                  </Link>
                  {showOverflow && (
                    <Link to={S.notifications} className="slim-alert__more">
                      +{overflowCount} more
                    </Link>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      <div ref={setShelfHostEl}>
        {d.mostBorrowed.length > 0 && (
          <Section
            title="Most borrowed this week"
            note="What other students are reading right now."
            action={<Link to={ROUTES.student.books} className="link-btn">View all</Link>}
          >
            {mostBorrowedShelf.length > 0 && (
              <BookGrid
                layout="shelf"
                ranked
                rankedCount={popularBooks.length}
                books={mostBorrowedShelf}
                meta={popularMeta}
                scrollable
                shelfLabel="Most borrowed this week"
              />
            )}
          </Section>
        )}

        <Section title="Recommended for you" action={<Link to={S.profile} className="link-btn">Edit interests</Link>}>
          <RecommendedBooks
            books={d.recommended ?? null}
            loading={dash.loading || !interestsReady}
            refreshKey={`${interestsKey}:${interestsVersion}`}
            fillerBooks={books}
            perRow={perRow}
            targetCount={SCROLL_SHELF_TARGET}
            scrollable
          />
        </Section>

        <Section
          title="Browse books"
          action={<Link to={S.books} className="link-btn">View all</Link>}
        >
          {catalog.loading ? (
            <LoadingState rows={2} />
          ) : catalog.error ? (
            <ErrorState message={catalog.error} onRetry={() => void catalog.reload()} />
          ) : books.length === 0 ? (
            <EmptyState title="No books are currently available." text="Visit the catalog again later." />
          ) : (
            <BookGrid books={browseBooks} scrollable shelfLabel="Browse books" />
          )}
        </Section>
      </div>
    </div>
  );
}
