import type { BookSummary } from "@/types";

export interface CatalogSnapshot {
  search: string;
  categoryId: string;
  availability: "" | "AVAILABLE" | "UNAVAILABLE";
  books: BookSummary[];
  total: number;
  page: number;
  scrollY: number;
}

// Preserves filters, loaded books, and scroll position when returning from a book details page.
let snapshot: CatalogSnapshot | null = null;

export function getBookCatalogSnapshot(): CatalogSnapshot | null {
  return snapshot;
}

export function setBookCatalogSnapshot(next: CatalogSnapshot | null): void {
  snapshot = next;
}

export function updateBookCatalogScrollY(scrollY: number): void {
  if (snapshot) snapshot.scrollY = scrollY;
}

export function clearBookCatalogSnapshot(): void {
  snapshot = null;
}
