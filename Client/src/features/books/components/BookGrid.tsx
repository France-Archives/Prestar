import { useState, type ReactNode } from "react";
import EmptyState from "@/components/feedback/EmptyState";
import { ROUTES } from "@/app/routeConfig";
import type { BookSummary } from "@/types";
import AvailabilityBadge from "./AvailabilityBadge";
import BookDetailsModal from "./BookDetailsModal";
import BookShelf, { type ShelfItem } from "./BookShelf";

interface BookGridProps {
  books: BookSummary[];
  emptyText?: string;
  layout?: "grid" | "row" | "shelf";
  /** Extra line per book id, shown above the availability (for example "42 loans"). */
  meta?: Record<string, ReactNode>;
  /** Show 1, 2, 3… on the covers. */
  ranked?: boolean;
  /** When ranked is true, limit rank badges to the first N real ranked books (unranked fillers get no badge). */
  rankedCount?: number;
  /** Render all books on a single horizontally scrollable shelf row. */
  scrollable?: boolean;
  /** Accessible label for the scrollable shelf region. */
  shelfLabel?: string;
}

/**
 * Keeps `primary` books first (deduplicated) and appends real, available (`availableCopies > 0`),
 * non-duplicate books from `candidates` until `targetCount` books are reached (or candidates run out).
 */
export function fillShelfToTarget(
  primary: BookSummary[],
  candidates: BookSummary[],
  targetCount: number,
): BookSummary[] {
  const seen = new Set<string>();
  const result: BookSummary[] = [];
  for (const book of primary) {
    if (seen.has(book.id)) continue;
    seen.add(book.id);
    result.push(book);
  }
  if (result.length === 0 || targetCount <= result.length) return result;

  for (const candidate of candidates) {
    if (result.length >= targetCount) break;
    if (candidate.availability.availableCopies <= 0 || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    result.push(candidate);
  }
  return result;
}

/**
 * Keeps `primary` books first (deduplicated) and appends real, available (`availableCopies > 0`),
 * non-duplicate books from `candidates` until the final row reaches a multiple of `perRow`.
 */
export function fillShelfToCompleteRows(
  primary: BookSummary[],
  candidates: BookSummary[],
  perRow: number,
): BookSummary[] {
  const seen = new Set<string>();
  const result: BookSummary[] = [];
  for (const book of primary) {
    if (seen.has(book.id)) continue;
    seen.add(book.id);
    result.push(book);
  }
  if (result.length === 0 || perRow <= 0) return result;
  const remainder = result.length % perRow;
  if (remainder === 0) return result;

  for (const candidate of candidates) {
    if (result.length % perRow === 0) break;
    if (candidate.availability.availableCopies <= 0 || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    result.push(candidate);
  }
  return result;
}

// Every collection uses the same shelf and card, and clicking a book opens the same details modal.
export default function BookGrid({
  books,
  emptyText = "No books match your search.",
  layout = "shelf",
  meta,
  ranked = false,
  rankedCount,
  scrollable = false,
  shelfLabel,
}: BookGridProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (books.length === 0) return <EmptyState title={emptyText} text="Try different words or clear the filters." />;

  const maxRanked = rankedCount ?? books.length;
  const items: ShelfItem[] = books.map((b, i) => ({
    id: b.id,
    title: b.title,
    subtitle: b.authors.map((a) => a.name).join(", ") || "Unknown author",
    coverUrl: b.coverImageUrl,
    href: ROUTES.student.bookDetails(b.id),
    rank: ranked && i < maxRanked ? i + 1 : undefined,
    caption: (
      <>
        {meta?.[b.id]}
        <AvailabilityBadge availability={b.availability} />
      </>
    ),
  }));
  const open = books.find((b) => b.id === openId);

  return (
    <>
      <BookShelf
        items={items}
        layout={layout}
        selectedId={openId}
        onSelect={(i) => setOpenId(i.id)}
        scrollable={scrollable}
        shelfLabel={shelfLabel}
      />
      {open && <BookDetailsModal bookId={open.id} title={open.title} onClose={() => setOpenId(null)} />}
    </>
  );
}