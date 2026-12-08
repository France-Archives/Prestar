import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import BookGrid, { fillShelfToCompleteRows, fillShelfToTarget } from "@/features/books/components/BookGrid";
import { ROUTES } from "@/app/routeConfig";
import * as booksService from "@/services/booksService";
import type { BookSummary } from "@/types";
import { describeError } from "@/utils/errors";

interface RecommendedBooksProps {
  books: BookSummary[] | null;
  /** Optional pool of real catalog books used to fill the shelf (available only, no duplicates). */
  fillerBooks?: BookSummary[];
  /** Current number of books per shelf row from the container width. */
  perRow?: number;
  /** Target total count for a horizontally scrollable shelf row. */
  targetCount?: number;
  /** Render as a single horizontally scrollable shelf row. */
  scrollable?: boolean;
}

export default function RecommendedBooks({
  books,
  fillerBooks = [],
  perRow = 0,
  targetCount,
  scrollable = false,
}: RecommendedBooksProps) {
  const [fallback, setFallback] = useState<BookSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (books !== null) {
      setFallback(null);
      setError(null);
      return;
    }
    let active = true;
    setError(null);
    void booksService.getRecommendedBooks().then((recommended) => {
      if (active) setFallback(recommended);
    }).catch((cause: unknown) => {
      if (active) setError(describeError(cause));
    });
    return () => {
      active = false;
    };
  }, [books, attempt]);

  const recommended = books ?? fallback;
  const shelfBooks = recommended?.length
    ? targetCount
      ? fillShelfToTarget(recommended, fillerBooks, Math.max(perRow, targetCount))
      : fillShelfToCompleteRows(recommended, fillerBooks, perRow)
    : [];
  return (
    <>
      {books === null && recommended === null && !error ? (
        <div className="book-row" aria-label="Loading recommendations" role="status">
          {Array.from({ length: 4 }, (_, index) => <div className="book-skel skeleton" key={index} />)}
          <span className="sr-only">Loading recommendations…</span>
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => setAttempt((value) => value + 1)} />
      ) : shelfBooks.length ? (
        <BookGrid books={shelfBooks} scrollable={scrollable} shelfLabel="Recommended for you" />
      ) : (
        <EmptyState
          title="No books match your interests yet"
          action={<Link to={ROUTES.student.profile} className="link-btn">Edit interests</Link>}
        />
      )}
    </>
  );
}