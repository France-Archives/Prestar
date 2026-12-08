import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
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
  // Old cover width & perRow thresholds: 124px (<480), 140px (480-1100), 156px (>1100).
  const cw = width < 480 ? 124 : width > 1100 ? 156 : 140;
  const perRow = Math.max(1, Math.floor((width - SHELF_SIDE_PAD + SHELF_GAP) / (cw + SHELF_GAP)));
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

export default function BookShelf({ items, onSelect, selectedId = null, layout = "shelf" }: BookShelfProps) {
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null);
  const { cw, perRow } = useShelfLayout(layout === "shelf" ? wrapEl : null);
  const reducedMotion = Boolean(useReducedMotion());
  const [reservedHeight, setReservedHeight] = useState<number | undefined>(undefined);
  const prevPerRowRef = useRef<number>(perRow);
  const lastHeightRef = useRef<number>(0);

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