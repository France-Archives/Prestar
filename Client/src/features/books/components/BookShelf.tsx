import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import BookCard from "./BookCard";
import BookCover from "./BookCover";

export interface ShelfItem {
  id: string;
  title: string;
  subtitle?: string;
  /** Real cover image. When null, BookCover draws a consistent placeholder. */
  coverUrl: string | null;
  href: string;
  caption?: ReactNode;
  rank?: number;
}

interface BookShelfProps {
  items: ShelfItem[];
  /** When given, clicking a book calls this instead of following href. */
  onSelect?: (item: ShelfItem) => void;
  selectedId?: string | null;
  /** "shelf" stands the books on wooden planks. "row" is one horizontal strip, "grid" wraps responsively. */
  layout?: "grid" | "row" | "shelf";
  /** When true, renders all items on one horizontally scrollable shelf row instead of wrapping into multiple rows. */
  scrollable?: boolean;
  /** Accessible label for the scrollable shelf region. */
  shelfLabel?: string;
}

export const SHELF_GAP = 16;
export const SHELF_SIDE_PAD = 32; // left + right padding inside a shelf

const SHELF_EASE: [number, number, number, number] = [0.2, 0.8, 0.2, 1];
const GLIDE_DURATION = 0.22;
const FADE_DURATION = 0.18;
const STAGGER_STEP = 0.03;

export interface ShelfLayoutMetrics {
  cw: number;
  perRow: number;
}

export function computeShelfLayout(width: number): ShelfLayoutMetrics {
  // Mobile (<480px): always 2 columns per shelf row, shrinking cover width if needed so there is no sideways scroll.
  if (width < 480) {
    const perRow = 2;
    const available = Math.max(160, width - SHELF_SIDE_PAD - SHELF_GAP);
    const cw = Math.min(124, Math.floor(available / perRow));
    return { cw, perRow };
  }
  const cw = width > 1100 ? 156 : 140;
  const perRow = Math.max(2, Math.floor((width - SHELF_SIDE_PAD + SHELF_GAP) / (cw + SHELF_GAP)));
  return { cw, perRow };
}

/**
 * Throttles ResizeObserver with requestAnimationFrame and ONLY updates state when `perRow`
 * or `cw` crosses a threshold, so books leave/return smoothly during the sidebar animation
 * at the exact moment space runs out or opens up.
 */
export function useShelfLayout(el: HTMLElement | null, initialWidth = 960): ShelfLayoutMetrics {
  const [metrics, setMetrics] = useState<ShelfLayoutMetrics>(() => computeShelfLayout(initialWidth));

  useLayoutEffect(() => {
    if (!el) return;
    let rafId = 0;

    const measure = () => {
      rafId = 0;
      const w = el.clientWidth;
      if (w <= 0) return;
      const next = computeShelfLayout(w);
      setMetrics((prev) =>
        prev.perRow === next.perRow && prev.cw === next.cw ? prev : next,
      );
    };

    measure();

    const ro = new ResizeObserver(() => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [el]);

  return metrics;
}

export default function BookShelf({
  items,
  onSelect,
  selectedId = null,
  layout = "shelf",
  scrollable = false,
  shelfLabel = "Book shelf",
}: BookShelfProps) {
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; moved: boolean; startX: number; startScrollLeft: number }>({
    active: false,
    moved: false,
    startX: 0,
    startScrollLeft: 0,
  });
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const { cw, perRow } = useShelfLayout(layout === "shelf" ? wrapEl : null);
  const reducedMotion = Boolean(useReducedMotion());
  const [reservedHeight, setReservedHeight] = useState<number | undefined>(undefined);
  const prevPerRowRef = useRef<number>(perRow);
  const lastHeightRef = useRef<number>(0);

  const syncScrollEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || !scrollable) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < maxScroll - 2);
  }, [scrollable]);

  useEffect(() => {
    if (layout !== "shelf" || !scrollable) return;
    const el = scrollerRef.current;
    if (!el) return;

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncScrollEdges();
      });
    };

    syncScrollEdges();
    el.addEventListener("scroll", scheduleSync, { passive: true });
    // Shift+wheel horizontal scroll requires a non-passive listener in Chromium; normal vertical wheel
    // and native two-finger horizontal trackpad swipes (deltaX) pass through untouched.
    const onWheel = (e: globalThis.WheelEvent) => {
      if (!e.shiftKey || e.deltaX !== 0 || e.deltaY === 0) return;
      if (el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(scheduleSync);
    ro.observe(el);

    return () => {
      el.removeEventListener("scroll", scheduleSync);
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [layout, scrollable, items.length, perRow, cw, syncScrollEdges]);

  const scrollByAmount = useCallback(
    (delta: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      el.scrollBy({ left: delta, behavior: reducedMotion ? "auto" : "smooth" });
    },
    [reducedMotion],
  );

  const handlePageScroll = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(cw + SHELF_GAP, Math.round(el.clientWidth * 0.85));
    scrollByAmount(direction * step);
  };

  const handleScrollerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      scrollByAmount(cw + SHELF_GAP);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      scrollByAmount(-(cw + SHELF_GAP));
    }
  };

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = scrollerRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;

    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
    };

    const onMouseMove = (moveEvent: globalThis.MouseEvent) => {
      const state = dragStateRef.current;
      if (!state.active) return;
      const dx = moveEvent.clientX - state.startX;
      if (!state.moved && Math.abs(dx) > 5) {
        state.moved = true;
        setDragging(true);
      }
      if (state.moved) {
        moveEvent.preventDefault();
        el.scrollLeft = state.startScrollLeft - dx;
      }
    };

    const onMouseUp = () => {
      const wasDrag = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      dragStateRef.current.moved = false;
      setDragging(false);
      if (wasDrag) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // Reserve shelf height briefly when perRow changes so rows below do not jump while books exit/enter.
  useEffect(() => {
    if (layout !== "shelf") return;
    if (prevPerRowRef.current === perRow) {
      if (wrapEl) lastHeightRef.current = wrapEl.offsetHeight;
      return;
    }
    const prev = prevPerRowRef.current;
    prevPerRowRef.current = perRow;
    if (reducedMotion || prev <= 0) return;

    if (lastHeightRef.current > 0) setReservedHeight(lastHeightRef.current);
    const timer = window.setTimeout(() => {
      setReservedHeight(undefined);
      if (wrapEl) lastHeightRef.current = wrapEl.offsetHeight;
    }, 240);
    return () => window.clearTimeout(timer);
  }, [perRow, layout, wrapEl, reducedMotion]);

  useEffect(() => {
    if (layout !== "shelf" || !wrapEl || reservedHeight !== undefined) return;
    lastHeightRef.current = wrapEl.offsetHeight;
  }, [layout, wrapEl, reservedHeight, items.length]);

  if (layout !== "shelf") {
    return (
      <ul className={`book-list ${layout === "row" ? "book-row" : "book-grid"}`}>
        {items.map((item) => (
          <li key={item.id}>
            <BookCard
              id={item.id}
              title={item.title}
              author={item.subtitle}
              coverUrl={item.coverUrl}
              href={item.href}
              caption={item.caption}
              rank={item.rank}
              selected={selectedId === item.id}
              onSelect={onSelect ? () => onSelect(item) : undefined}
            />
          </li>
        ))}
      </ul>
    );
  }

  const rows: ShelfItem[][] = [];
  for (let i = 0; i < items.length; i += perRow) rows.push(items.slice(i, i + perRow));

  const cover = (item: ShelfItem) => {
    const inner = (
      <div className="book-card__3d">
        <div className="book-card__3d-face book-card__3d-front">
          <BookCover src={item.coverUrl} title={item.title} author={item.subtitle} />
        </div>
        <div className="book-card__3d-face book-card__3d-spine" aria-hidden="true" />
        <div className="book-card__3d-face book-card__3d-pages" aria-hidden="true" />
        <div className="book-card__3d-face book-card__3d-top" aria-hidden="true" />
        <div className="book-card__3d-face book-card__3d-back" aria-hidden="true" />
        <div className="book-card__3d-overlay">
          {item.rank !== undefined && <span className="book-card__rank" aria-hidden="true">{item.rank}</span>}
          <span className="book-card__hint" aria-hidden="true">View details</span>
        </div>
      </div>
    );
    return onSelect ? (
      <button type="button" className="book-card__cover" aria-label={`View ${item.title}`} aria-haspopup="dialog" aria-pressed={selectedId === item.id} onClick={() => onSelect(item)}>
        {inner}
      </button>
    ) : (
      <Link to={item.href} className="book-card__cover" aria-label={`View ${item.title}`}>
        {inner}
      </Link>
    );
  };

  const layoutTransition = reducedMotion
    ? { duration: 0 }
    : { duration: GLIDE_DURATION, ease: SHELF_EASE };

  if (scrollable) {
    const totalSlots = Math.max(perRow, items.length);
    const rowLen = items.length;
    // DEV NOTE (horizontal shelf scrolling requirements):
    // 1. Every ancestor (.dash-section, .bshelf-scroll-shell, .bshelf-scroller) must keep `min-width: 0; max-width: 100%`
    //    and no `overflow: hidden` clipping above `.bshelf-scroller`.
    // 2. `.bshelf.bshelf--scroll` (plus its stage/books/labels) must stay `width: max-content; min-width: 100%`
    //    AFTER `.bshelf { width: 100% }` in polish.css so `scrollWidth > clientWidth` and the plank scrolls with the books.
    return (
      <div
        ref={setWrapEl}
        className="bshelf-scroll-shell"
        data-more-left={canScrollLeft ? "true" : undefined}
        data-more-right={canScrollRight ? "true" : undefined}
        style={reservedHeight ? { minHeight: `${reservedHeight}px` } : undefined}
      >
        <div className="bshelf-scroll-backdrop-hint bshelf-scroll-backdrop-hint--left" aria-hidden="true" />
        <div className="bshelf-scroll-backdrop-hint bshelf-scroll-backdrop-hint--right" aria-hidden="true" />
        <button
          type="button"
          className="bshelf-arrow bshelf-arrow--prev"
          aria-label="Scroll books left"
          aria-disabled={!canScrollLeft}
          disabled={!canScrollLeft}
          onClick={() => handlePageScroll(-1)}
        >
          <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="bshelf-arrow bshelf-arrow--next"
          aria-label="Scroll books right"
          aria-disabled={!canScrollRight}
          disabled={!canScrollRight}
          onClick={() => handlePageScroll(1)}
        >
          <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <div
          ref={scrollerRef}
          className={`bshelf-scroller${dragging ? " is-dragging" : ""}`}
          role="region"
          aria-label={shelfLabel}
          tabIndex={0}
          onKeyDown={handleScrollerKeyDown}
          onMouseDown={handleMouseDown}
          onClickCapture={handleClickCapture}
        >
          <div
            className="bshelf bshelf--scroll"
            style={{
              "--cw": `${cw}px`,
              "--gap": `${SHELF_GAP}px`,
              "--n": perRow,
              "--total": totalSlots,
            } as CSSProperties}
          >
            <div className="bshelf__stage">
              <ul className="bshelf__books">
                <AnimatePresence initial={false} mode="popLayout">
                  {items.map((item, idx) => {
                    const enterDelay = reducedMotion ? 0 : Math.max(0, idx - prevPerRowRef.current) * STAGGER_STEP;
                    const exitDelay = reducedMotion ? 0 : Math.max(0, rowLen - 1 - idx) * STAGGER_STEP;
                    return (
                      <motion.li
                        key={item.id}
                        layout={reducedMotion ? false : "position"}
                        initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                        animate={{
                          opacity: 1,
                          scale: 1,
                          transition: reducedMotion
                            ? { duration: 0 }
                            : { duration: FADE_DURATION, delay: enterDelay, ease: SHELF_EASE },
                        }}
                        exit={
                          reducedMotion
                            ? { opacity: 0, transition: { duration: 0 } }
                            : {
                                opacity: 0,
                                scale: 0.96,
                                transition: { duration: FADE_DURATION, delay: exitDelay, ease: SHELF_EASE },
                              }
                        }
                        transition={{ layout: layoutTransition }}
                        className={`bshelf__slot${selectedId === item.id ? " is-selected" : ""}`}
                      >
                        {cover(item)}
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
              <div className="bshelf__plank" aria-hidden="true" />
              <div className="bshelf__front" aria-hidden="true" />
            </div>
            <ul className="bshelf__labels">
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item, idx) => {
                  const enterDelay = reducedMotion ? 0 : Math.max(0, idx - prevPerRowRef.current) * STAGGER_STEP;
                  const exitDelay = reducedMotion ? 0 : Math.max(0, rowLen - 1 - idx) * STAGGER_STEP;
                  return (
                    <motion.li
                      key={item.id}
                      layout={reducedMotion ? false : "position"}
                      initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                      animate={{
                        opacity: 1,
                        scale: 1,
                        transition: reducedMotion
                          ? { duration: 0 }
                          : { duration: FADE_DURATION, delay: enterDelay, ease: SHELF_EASE },
                      }}
                      exit={
                        reducedMotion
                          ? { opacity: 0, transition: { duration: 0 } }
                          : {
                              opacity: 0,
                              scale: 0.96,
                              transition: { duration: FADE_DURATION, delay: exitDelay, ease: SHELF_EASE },
                            }
                      }
                      transition={{ layout: layoutTransition }}
                      className="book-card__meta"
                    >
                      <h3 title={item.title}>{item.title}</h3>
                      {item.subtitle && <p>{item.subtitle}</p>}
                      {item.caption}
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={setWrapEl}
      className="bshelf-wrap"
      style={reservedHeight ? { minHeight: `${reservedHeight}px` } : undefined}
    >
      {rows.map((row, r) => {
        const rowLen = row.length;
        return (
          <div
            key={r}
            className="bshelf"
            style={{
              "--cw": `${cw}px`,
              "--gap": `${SHELF_GAP}px`,
              "--n": perRow,
            } as CSSProperties}
          >
            <div className="bshelf__stage">
              <ul className="bshelf__books">
                <AnimatePresence initial={false} mode="popLayout">
                  {row.map((item, idx) => {
                    const enterDelay = reducedMotion ? 0 : Math.max(0, idx - prevPerRowRef.current) * STAGGER_STEP;
                    const exitDelay = reducedMotion ? 0 : Math.max(0, rowLen - 1 - idx) * STAGGER_STEP;
                    return (
                      <motion.li
                        key={item.id}
                        layout={reducedMotion ? false : "position"}
                        initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                        animate={{
                          opacity: 1,
                          scale: 1,
                          transition: reducedMotion
                            ? { duration: 0 }
                            : { duration: FADE_DURATION, delay: enterDelay, ease: SHELF_EASE },
                        }}
                        exit={
                          reducedMotion
                            ? { opacity: 0, transition: { duration: 0 } }
                            : {
                                opacity: 0,
                                scale: 0.96,
                                transition: { duration: FADE_DURATION, delay: exitDelay, ease: SHELF_EASE },
                              }
                        }
                        transition={{ layout: layoutTransition }}
                        className={`bshelf__slot${selectedId === item.id ? " is-selected" : ""}`}
                      >
                        {cover(item)}
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
              <div className="bshelf__plank" aria-hidden="true" />
              <div className="bshelf__front" aria-hidden="true" />
            </div>
            <ul className="bshelf__labels">
              <AnimatePresence initial={false} mode="popLayout">
                {row.map((item, idx) => {
                  const enterDelay = reducedMotion ? 0 : Math.max(0, idx - prevPerRowRef.current) * STAGGER_STEP;
                  const exitDelay = reducedMotion ? 0 : Math.max(0, rowLen - 1 - idx) * STAGGER_STEP;
                  return (
                    <motion.li
                      key={item.id}
                      layout={reducedMotion ? false : "position"}
                      initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                      animate={{
                        opacity: 1,
                        scale: 1,
                        transition: reducedMotion
                          ? { duration: 0 }
                          : { duration: FADE_DURATION, delay: enterDelay, ease: SHELF_EASE },
                      }}
                      exit={
                        reducedMotion
                          ? { opacity: 0, transition: { duration: 0 } }
                          : {
                              opacity: 0,
                              scale: 0.96,
                              transition: { duration: FADE_DURATION, delay: exitDelay, ease: SHELF_EASE },
                            }
                      }
                      transition={{ layout: layoutTransition }}
                      className="book-card__meta"
                    >
                      <h3 title={item.title}>{item.title}</h3>
                      {item.subtitle && <p>{item.subtitle}</p>}
                      {item.caption}
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </div>
        );
      })}
    </div>
  );
}