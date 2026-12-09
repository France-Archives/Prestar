import { useEffect, useState } from "react";
import { getBookCatalogSnapshot } from "@/features/books/catalogSnapshot";
import * as booksService from "@/services/booksService";

export interface BookCoverInfo {
  coverImageUrl: string | null;
  author: string | null;
}

interface CoverCache {
  byId: Map<string, BookCoverInfo>;
  byTitle: Map<string, BookCoverInfo>;
}

let cachedCovers: CoverCache | null = null;
let inflight: Promise<CoverCache> | null = null;

function buildFromSnapshot(): CoverCache | null {
  const snap = getBookCatalogSnapshot();
  if (!snap || snap.books.length === 0) return null;
  const byId = new Map<string, BookCoverInfo>();
  const byTitle = new Map<string, BookCoverInfo>();
  for (const b of snap.books) {
    const info: BookCoverInfo = {
      coverImageUrl: b.coverImageUrl ?? null,
      author: b.authors.map((a) => a.name).join(", ") || null,
    };
    byId.set(String(b.id), info);
    byTitle.set(b.title.trim().toLowerCase(), info);
  }
  return { byId, byTitle };
}

async function loadBookCovers(): Promise<CoverCache> {
  if (cachedCovers) return cachedCovers;
  if (inflight) return inflight;
  inflight = booksService
    .listBooks({ page: 1, pageSize: 100 })
    .then((res) => {
      const byId = new Map<string, BookCoverInfo>();
      const byTitle = new Map<string, BookCoverInfo>();
      for (const b of res.data) {
        const info: BookCoverInfo = {
          coverImageUrl: b.coverImageUrl ?? null,
          author: b.authors.map((a) => a.name).join(", ") || null,
        };
        byId.set(String(b.id), info);
        byTitle.set(b.title.trim().toLowerCase(), info);
      }
      cachedCovers = { byId, byTitle };
      return cachedCovers;
    })
    .catch(() => ({ byId: new Map(), byTitle: new Map() }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/**
 * Reuses the same book cover source as Find books (catalog snapshot + booksService.listBooks)
 * so My books cards display real covers without changing any backend API.
 */
export function useStudentBookCovers() {
  const [cache, setCache] = useState<CoverCache>(() => cachedCovers ?? buildFromSnapshot() ?? { byId: new Map(), byTitle: new Map() });

  useEffect(() => {
    let mounted = true;
    void loadBookCovers().then((loaded) => {
      if (mounted) setCache(loaded);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const lookup = (bookId?: string | null, title?: string | null): BookCoverInfo => {
    if (bookId && cache.byId.has(String(bookId))) {
      return cache.byId.get(String(bookId))!;
    }
    if (title) {
      const hit = cache.byTitle.get(title.trim().toLowerCase());
      if (hit) return hit;
    }
    return { coverImageUrl: null, author: null };
  };

  return { lookup };
}
