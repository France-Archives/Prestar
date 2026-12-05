import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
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
import BookGrid from "@/features/books/components/BookGrid";
import PageHero from "@/components/layout/PageHero";
import AccountRestrictionAlert from "../components/AccountRestrictionAlert";
import DueDateAlert from "../components/DueDateAlert";
import DeskCodeButton from "../components/DeskCodeButton";
import RecommendedBooks from "../components/RecommendedBooks";

const S = ROUTES.student;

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
  const { user } = useAuth();
  const dash = useAsync(() => reportsService.getStudentDashboard(), []);
  // Titles and pickup deadlines for books held at the desk (the dashboard summary only has ids).
  const requests = useAsync(() => borrowingService.listMyBorrowingRequests({ status: "APPROVED" }), []);
  const catalog = useAsync(
    () => booksService.listBooks({ pageSize: 6 }),
    [],
  );

  if (dash.loading) return <div className="page"><LoadingState rows={4} /></div>;
  if (dash.error || !dash.data) {
    return <div className="page"><ErrorState message={dash.error ?? "Could not load the dashboard."} onRetry={() => void dash.reload()} /></div>;
  }

  const d = dash.data;
  const firstName = user?.displayName.split(" ")[0] ?? "";
  const offered = d.reservations.filter((r) => r.status === "OFFERED").length;
  // A pending COR is shown only on the COR page.
  const needsCor = d.cor.status !== "APPROVED" && d.cor.status !== "PENDING";

  const books = catalog.data?.data ?? [];
  const byId = new Map(books.map((b) => [b.id, b] as const));
  const popular = d.mostBorrowed.flatMap((p) => {
    const book = p.book ?? byId.get(p.bookId);
    return book ? [{ book, loans: p.loanCount }] : [];
  });
  const popularMeta = Object.fromEntries(popular.map(({ book, loans }) => [book.id, <span key={book.id} className="book-card__stat">{loans} {loans === 1 ? "loan" : "loans"}</span>]));
  const pickups = requests.data ?? [];
  const loans = [...d.activeLoans].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  const atDesk = pickups.length + loans.length;

  return (
    <div className="page">
      <PageHero
        title={`${greeting()}, ${firstName}.`}
        description="Find your next book to borrow."
        actions={<Link to={S.books} className="btn btn-primary">Browse the catalog</Link>}
      />

      <div className="dash-notices">
        <AccountRestrictionAlert accountStatus={d.accountStatus} suspension={d.suspension} />
        {d.accountStatus === "PENDING_VERIFICATION" && <Alert kind="warn">Verify your email to activate borrowing. Enter the verification code we sent to your email.</Alert>}
        {needsCor && (
          <Alert kind="warn">
            Submit your COR for this term to start borrowing. <Link to={S.uploadCor}>Submit COR</Link>
          </Alert>
        )}
        {offered > 0 && (
          <Alert kind="warn">
            {offered === 1 ? "A reserved copy is" : `${offered} reserved copies are`} held for you. <Link to={S.reservations}>View reservations</Link>
          </Alert>
        )}
        <DueDateAlert loans={d.activeLoans} />
      </div>

      <Section
        title="Your books"
        note={atDesk > 0 ? "Show your library code at the desk to pick up or return a book." : undefined}
        action={atDesk > 0 ? <DeskCodeButton /> : undefined}
      >
        {atDesk === 0 ? (
          <p className="subtle your-books__empty">
            {requests.loading ? "Loading your books…" : <>Nothing to pick up or return. <Link to={S.books}>Find a book to borrow</Link></>}
          </p>
        ) : (
          <ul className="your-books">
            {pickups.map((r) => (
              <li key={`r${r.id}`} className="your-books__row">
                <span className="your-books__title">{r.bookTitle}</span>
                <span className="your-books__state your-books__state--ready">Ready for pickup</span>
                <span className="your-books__when">{r.pickupDeadline ? `Pick up by ${formatDate(r.pickupDeadline)}` : "Waiting at the desk"}</span>
              </li>
            ))}
            {loans.map((l) => {
              const left = daysUntil(l.dueAt);
              return (
                <li key={`l${l.id}`} className="your-books__row">
                  <span className="your-books__title">{l.bookTitle}</span>
                  <span className={`your-books__state${left < 0 ? " your-books__state--late" : ""}`}>
                    {left < 0 ? `${-left} day${left === -1 ? "" : "s"} overdue` : left === 0 ? "Due today" : `${left} day${left === 1 ? "" : "s"} left`}
                  </span>
                  <span className="your-books__when">Due {formatDate(l.dueAt)}</span>
                </li>
              );
            })}
          </ul>
        )}
        {atDesk > 0 && <Link to={S.borrowings} className="link-btn your-books__all">All my books</Link>}
      </Section>

      {d.mostBorrowed.length > 0 && (
        <Section
          title="Most borrowed this week"
          note="What other students are reading right now."
          action={<Link to={ROUTES.student.books} className="link-btn">View all</Link>}
        >
          {popular.length > 0 && <BookGrid layout="shelf" ranked books={popular.map((p) => p.book)} meta={popularMeta} />}
        </Section>
      )}

      <Section title="Recommended for you" action={<Link to={S.profile} className="link-btn">Edit interests</Link>}>
        {d.recommended?.length === 0 ? (
          <p className="subtle your-books__empty">No books match your interests yet. Try adding more topics.</p>
        ) : (
          <RecommendedBooks books={d.recommended?.slice(0, 6) ?? null} />
        )}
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
          <BookGrid books={books.slice(0, 6)} />
        )}
      </Section>
    </div>
  );
}