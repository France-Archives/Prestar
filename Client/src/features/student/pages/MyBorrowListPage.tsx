import { useState } from "react";
import { Link } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import EmptyState from "@/components/feedback/EmptyState";
import LoadingState from "@/components/feedback/LoadingState";
import { CheckboxField, SelectField } from "@/components/forms/FormField";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useBorrowList } from "@/context/BorrowListContext";
import { useAsync } from "@/hooks/useAsync";
import * as booksService from "@/services/booksService";
import * as borrowingService from "@/services/borrowingService";
import * as reservationsService from "@/services/reservationsService";
import type { UUID } from "@/types";
import { DURATION_OPTIONS } from "@/utils/constants";
import { describeError } from "@/utils/errors";

interface Result {
  bookId: UUID;
  title: string;
  ok: boolean;
  message: string;
}

export default function MyBorrowListPage() {
  const { items, updateItem, removeItem } = useBorrowList();
  const [reserve, setReserve] = useState<Record<UUID, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ids = items.map((item) => item.book.id).join("|");
  // The stored list can be stale (or a title gone), so availability is always fetched fresh; one failing title must not hide the rest.
  const availability = useAsync(() => Promise.all(items.map((item) => booksService.getBook(item.book.id).catch(() => null))), [ids]);
  const freshBooks = new Map((availability.data ?? []).flatMap((book) => book ? [[book.id, book] as const] : []));

  // A title with no copy left can only be reserved, and only if the student says so.
  const unavailable = (bookId: UUID) => freshBooks.get(bookId)?.availability.availableCopies === 0;

  const canSubmit = items.length > 0 && !availability.loading && items.every((item) => freshBooks.has(item.book.id) && (!unavailable(item.book.id) || reserve[item.book.id]));

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const next: Result[] = [];
      for (const { book, requestedDurationDays } of items) {
        const title = book.title;
        try {
          if (unavailable(book.id)) {
            await reservationsService.createReservation({ bookId: book.id, requestedDurationDays });
            next.push({ bookId: book.id, title, ok: true, message: "You joined the reservation queue." });
          } else {
            const request = await borrowingService.createBorrowingRequest({ bookId: book.id, requestedDurationDays });
            next.push({ bookId: book.id, title, ok: true, message: request.message });
          }
        } catch (error) {
          next.push({ bookId: book.id, title, ok: false, message: describeError(error) });
        }
      }
      setResults(next);
      next.filter((result) => result.ok).forEach((result) => removeItem(result.bookId));
      if (next.some((result) => !result.ok)) void availability.reload();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page">
      <PageHero title="My Borrow List" description="Review each title and duration before submitting. Each title is processed independently, one copy per title." compact />

      {results && (
        <section className="stack" aria-live="polite">
          <h2>Submission results</h2>
          {results.map((result) => (
            <Alert key={result.bookId} kind={result.ok ? "ok" : "error"}>
              <strong>{result.title}:</strong> {result.ok ? "completed" : "not completed"}. {result.message}
            </Alert>
          ))}
          {results.some((result) => result.ok) && <p className="subtle">Approved requests are held for pickup; the loan begins only after physical handover.</p>}
          <Link to={`${ROUTES.student.borrowings}?tab=requests`}>View borrowing requests</Link>
        </section>
      )}

      {availability.loading && items.length > 0 ? (
        <LoadingState rows={3} />
      ) : items.length === 0 ? (
        !results && <EmptyState title="Your borrow list is empty" text="Add available titles from the catalog, then review them here." action={<Link to={ROUTES.student.books} className="btn btn-primary">Browse books</Link>} />
      ) : (
        <div className="stack">
          {items.map((item) => {
            const book = freshBooks.get(item.book.id);
            return (
              <article key={item.book.id} className="card card-pad stack">
                <div className="row-actions" style={{ justifyContent: "space-between" }}>
                  <div>
                    <h2>{item.book.title}</h2>
                    <p className="subtle">{item.book.authors.map((author) => author.name).join(", ") || "Unknown author"}{book && ` · ${book.availability.availableCopies} available now`}</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => removeItem(item.book.id)}>Remove</Button>
                </div>
                <SelectField custom label="Borrowing duration" value={item.requestedDurationDays} onChange={(event) => updateItem(item.book.id, { requestedDurationDays: Number(event.target.value) as typeof item.requestedDurationDays })}>
                  {DURATION_OPTIONS.map((days) => <option key={days} value={days}>{days} days</option>)}
                </SelectField>
                {!book && <Alert kind="warn">Availability could not be checked for this title. Remove it, or reload the page to try again.</Alert>}
                {unavailable(item.book.id) && (
                  <div className="stack">
                    <Alert kind="warn">No copy is available right now. You can join the reservation queue instead.</Alert>
                    <CheckboxField
                      label="Reserve this title instead of borrowing it"
                      checked={Boolean(reserve[item.book.id])}
                      onChange={(event) => setReserve((current) => ({ ...current, [item.book.id]: event.target.checked }))}
                    />
                  </div>
                )}
              </article>
            );
          })}
          <div className="row-actions">
            <Button onClick={() => setConfirming(true)} disabled={!canSubmit || submitting}>Submit reviewed list</Button>
            <Link to={ROUTES.student.books} className="btn btn-ghost">Continue browsing</Link>
          </div>
          {confirming && (
            <ConfirmDialog
              title="Submit your reviewed borrow list?"
              message={`We will submit requests for ${items.map((item) => item.book.title).join(", ")} and any reservations you explicitly selected.`}
              details={items.slice(0, 3).map((item) => ({ label: "Book", value: `${item.book.title} · ${unavailable(item.book.id) ? "reservation" : `${item.requestedDurationDays} days`}` }))}
              confirmLabel="Submit list"
              onClose={() => setConfirming(false)}
              onConfirm={submit}
            />
          )}
        </div>
      )}
    </div>
  );
}
