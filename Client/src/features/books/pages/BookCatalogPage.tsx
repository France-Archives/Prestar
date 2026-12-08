import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Button from "@/components/common/Button";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import { useSearchTerm } from "@/hooks/useSearchTerm";
import * as booksService from "@/services/booksService";
import type { BookListParams, BookSummary } from "@/types";
import { describeError } from "@/utils/errors";
import {
  getBookCatalogSnapshot,
  setBookCatalogSnapshot,
  updateBookCatalogScrollY,
  type CatalogSnapshot,
} from "../catalogSnapshot";
import BookFilters, { type BookFilterValues } from "../components/BookFilters";
import BookGrid from "../components/BookGrid";

const PAGE_SIZE = 24;

function canRestoreSnapshot(urlSearch: string): CatalogSnapshot | null {
  const saved = getBookCatalogSnapshot();
  if (!saved) return null;
  if (urlSearch && urlSearch !== saved.search) return null;
  return saved;
}

export default function BookCatalogPage() {
  const [urlSearch, setSearch] = useSearchTerm();
  const initialRestoreRef = useRef<CatalogSnapshot | null>(canRestoreSnapshot(urlSearch));
  const restored = initialRestoreRef.current;

  const [filters, setFilters] = useState<Pick<BookFilterValues, "categoryId" | "availability">>(() => ({
    categoryId: restored?.categoryId ?? "",
    availability: restored?.availability ?? "",
  }));
  const [loadedBooks, setLoadedBooks] = useState<BookSummary[]>(() => restored?.books ?? []);
  const [total, setTotal] = useState<number>(() => restored?.total ?? 0);
  const [page, setPage] = useState<number>(() => restored?.page ?? 1);
  const [hasLoaded, setHasLoaded] = useState<boolean>(() => Boolean(restored));
  const [loading, setLoading] = useState<boolean>(() => !restored);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [restoringSearch, setRestoringSearch] = useState(() => Boolean(restored?.search && !urlSearch));
  const search = restoringSearch && restored ? restored.search : urlSearch;
  const requestSeqRef = useRef(0);
  const skipFirstFetchRef = useRef(Boolean(restored));
  const scrollYRef = useRef(restored?.scrollY ?? 0);

  // If we restored a search query that was cleared from the URL on Back navigation, sync ?q= back to the URL.
  useEffect(() => {
    if (!restoringSearch || !restored?.search) return;
    setSearch(restored.search);
    setRestoringSearch(false);
    // Only run once on mount for restoration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restore scroll position after returning from a book page.
  useLayoutEffect(() => {
    if (!restored || restored.scrollY <= 0) return;
    const targetY = restored.scrollY;
    const rafId = window.requestAnimationFrame(() => {
      window.scrollTo(0, targetY);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [restored]);

  // Background-refresh all restored pages so availability and book details stay fresh without losing scroll or filters.
  useEffect(() => {
    if (!restored) return;
    const seq = ++requestSeqRef.current;
    const { search: q, categoryId, availability, page: restoredPageCount } = restored;

    void (async () => {
      try {
        const pageNumbers = Array.from({ length: Math.max(1, restoredPageCount) }, (_, i) => i + 1);
        const results = await Promise.all(
          pageNumbers.map((p) =>
            booksService.listBooks({
              search: q.trim() || undefined,
              categoryId: categoryId || undefined,
              availability: (availability || undefined) as BookListParams["availability"],
              page: p,
              pageSize: PAGE_SIZE,
            }),
          ),
        );
        if (seq !== requestSeqRef.current) return;

        const seen = new Set<string>();
        const merged: BookSummary[] = [];
        for (const res of results) {
          for (const book of res.data) {
            if (seen.has(book.id)) continue;
            seen.add(book.id);
            merged.push(book);
          }
        }
        const latestTotal = results[results.length - 1]?.meta.total ?? merged.length;
        const effectivePages = Math.max(1, Math.min(restoredPageCount, Math.ceil(latestTotal / PAGE_SIZE) || 1));

        setLoadedBooks(merged);
        setTotal(latestTotal);
        setPage(effectivePages);
        setBookCatalogSnapshot({
          search: q,
          categoryId,
          availability,
          books: merged,
          total: latestTotal,
          page: effectivePages,
          scrollY: scrollYRef.current,
        });
      } catch {
        // Keep the already-displayed restored catalog if the silent background refresh fails.
      }
    })();
    // Only run once on mount when restoring a saved snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track latest scroll position for snapshot restoration.
  useEffect(() => {
    const onScroll = () => {
      scrollYRef.current = window.scrollY;
      updateBookCatalogScrollY(window.scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scrollYRef.current = window.scrollY;
      updateBookCatalogScrollY(window.scrollY);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const categories = useAsync(() => booksService.listCategories(), []);

  const fetchFirstPage = useCallback(async (querySearch: string, categoryId: string, availability: "" | "AVAILABLE" | "UNAVAILABLE") => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await booksService.listBooks({
        search: querySearch.trim() || undefined,
        categoryId: categoryId || undefined,
        availability: (availability || undefined) as BookListParams["availability"],
        page: 1,
        pageSize: PAGE_SIZE,
      });
      if (seq !== requestSeqRef.current) return;
      setLoadedBooks(res.data);
      setTotal(res.meta.total);
      setPage(1);
      setHasLoaded(true);
      setBookCatalogSnapshot({
        search: querySearch,
        categoryId,
        availability,
        books: res.data,
        total: res.meta.total,
        page: 1,
        scrollY: window.scrollY,
      });
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      setError(describeError(e));
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (skipFirstFetchRef.current) {
      skipFirstFetchRef.current = false;
      return;
    }
    void fetchFirstPage(search, filters.categoryId, filters.availability);
  }, [search, filters.categoryId, filters.availability, fetchFirstPage]);

  const loadMore = async () => {
    if (loadingMore || loading || loadedBooks.length >= total) return;
    const nextPage = page + 1;
    const seq = ++requestSeqRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await booksService.listBooks({
        search: search.trim() || undefined,
        categoryId: filters.categoryId || undefined,
        availability: (filters.availability || undefined) as BookListParams["availability"],
        page: nextPage,
        pageSize: PAGE_SIZE,
      });
      if (seq !== requestSeqRef.current) return;
      setLoadedBooks((prev) => {
        const seen = new Set(prev.map((b) => b.id));
        const merged = [...prev, ...res.data.filter((b) => !seen.has(b.id))];
        setBookCatalogSnapshot({
          search,
          categoryId: filters.categoryId,
          availability: filters.availability,
          books: merged,
          total: res.meta.total,
          page: nextPage,
          scrollY: scrollYRef.current,
        });
        return merged;
      });
      setTotal(res.meta.total);
      setPage(nextPage);
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      setError(describeError(e));
    } finally {
      if (seq === requestSeqRef.current) setLoadingMore(false);
    }
  };

  const change = (next: BookFilterValues) => {
    initialRestoreRef.current = null;
    if (next.search !== search) setSearch(next.search); // "Clear filters" also clears the search
    setFilters({ categoryId: next.categoryId, availability: next.availability });
  };

  return (
    <div className="page">
      <PageHero title="Find books" description="Search the collection. Request an available book or reserve one when every copy is out." compact />
      <BookFilters
        values={{ search, ...filters }}
        categories={categories.data ?? []}
        totalCount={hasLoaded ? total : undefined}
        onChange={change}
      />
      <div style={{ marginTop: 14 }}>
        {loading && !hasLoaded ? (
          <LoadingState rows={3} />
        ) : error && !hasLoaded ? (
          <ErrorState message={error} onRetry={() => void fetchFirstPage(search, filters.categoryId, filters.availability)} />
        ) : (
          <>
            <h2 className="sr-only">Results</h2>
            <BookGrid books={loadedBooks} />
            {error && <ErrorState message={error} onRetry={() => void loadMore()} />}
            {total > 0 && (
              <div className="book-catalog__more">
                <p className="subtle">
                  Showing {loadedBooks.length} of {total}
                </p>
                {loadedBooks.length < total && (
                  <Button
                    variant="ghost"
                    loading={loadingMore}
                    disabled={loadingMore}
                    onClick={() => void loadMore()}
                  >
                    {loadingMore ? "Loading…" : "Load more"}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}