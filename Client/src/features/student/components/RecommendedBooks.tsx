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
  /** True while parent dashboard or interests are loading/refetching. */
  loading?: boolean;
  /** Changes whenever saved interests change, triggering a fresh fallback fetch if books is null. */
  refreshKey?: string;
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
  loading = false,
  refreshKey = "",
  fillerBooks = [],
  perRow = 0,
  targetCount,
  scrollable = false,
}: RecommendedBooksProps) {
  const [fallback, setFallback] = useState<BookSummary[] | null>(null);
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loading) return;
    if (books !== null) {
      setFallback(null);
      setFallbackLoading(false);
      setError(null);
      return;
    }
    let active = true;
    setError(null);
    setFallback(null);
    setFallbackLoading(true);
    void booksService.getRecommendedBooks().then((recommended) => {
      if (active) {
        setFallback(recommended);
        setFallbackLoading(false);
      }
    }).catch((cause: unknown) => {
      if (active) {
        setError(describeError(cause));
        setFallbackLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [books, loading, refreshKey, attempt]);

  const recommended = books ?? fallback;
  const isLoading = loading || fallbackLoading || (books === null && recommended === null && !error);
  const shelfBooks = recommended?.length
    ? targetCount
      ? fillShelfToTarget(recommended, fillerBooks, Math.max(perRow, targetCount))
      : fillShelfToCompleteRows(recommended, fillerBooks, perRow)
    : [];
  return (
    <>
      {isLoading ? (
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