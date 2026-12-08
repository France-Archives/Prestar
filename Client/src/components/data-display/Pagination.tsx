import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationProps {
  page: number;
  totalPages: number;
  from: number;
  to: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  /** Optional direct page-jump callback. When provided, shows page number buttons with ellipsis. */
  onPageChange?: (page: number) => void;
}

type PageToken = number | "ellipsis-left" | "ellipsis-right";

function buildPageTokens(page: number, totalPages: number): PageToken[] {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const tokens: PageToken[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);

  if (start > 2) {
    tokens.push(start === 3 ? 2 : "ellipsis-left");
  }
  for (let p = start; p <= end; p += 1) {
    tokens.push(p);
  }
  if (end < totalPages - 1) {
    tokens.push(end === totalPages - 2 ? totalPages - 1 : "ellipsis-right");
  }
  tokens.push(totalPages);
  return tokens;
}

export default function Pagination({
  page,
  totalPages,
  from,
  to,
  total,
  onPrev,
  onNext,
  onPageChange,
}: PaginationProps) {
  if (total === 0 || totalPages <= 1) return null;

  const isFirst = page <= 1;
  const isLast = page >= totalPages;
  const tokens = onPageChange ? buildPageTokens(page, totalPages) : [];

  return (
    <nav className="pager" aria-label="Pagination">
      <p className="pager__summary">
        Showing {from}–{to} of {total}
      </p>
      <div className="pager__controls">
        <button
          type="button"
          className="pager__btn pager__nav"
          aria-label="Previous page"
          aria-disabled={isFirst}
          disabled={isFirst}
          onClick={onPrev}
        >
          <ChevronLeft size={16} aria-hidden="true" />
          <span className="pager__nav-label">Prev</span>
        </button>

        {onPageChange ? (
          <>
            <div className="pager__pages">
              {tokens.map((token) =>
                typeof token === "number" ? (
                  <button
                    key={token}
                    type="button"
                    className={`pager__btn pager__num${token === page ? " is-active" : ""}`}
                    aria-label={`Page ${token}`}
                    aria-current={token === page ? "page" : undefined}
                    onClick={() => {
                      if (token !== page) onPageChange(token);
                    }}
                  >
                    {token}
                  </button>
                ) : (
                  <span key={token} className="pager__ellipsis" aria-hidden="true">
                    …
                  </span>
                ),
              )}
            </div>
            <span className="pager__mobile-page" aria-live="polite">
              Page {page} of {totalPages}
            </span>
          </>
        ) : (
          <span className="pager__fallback-page" aria-live="polite">
            Page {page} of {totalPages}
          </span>
        )}

        <button
          type="button"
          className="pager__btn pager__nav"
          aria-label="Next page"
          aria-disabled={isLast}
          disabled={isLast}
          onClick={onNext}
        >
          <span className="pager__nav-label">Next</span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}