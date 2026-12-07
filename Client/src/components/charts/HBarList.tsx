import { useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChartEmpty } from "./ChartEmpty";
import "./charts.css";

export interface HBarItem {
  id: string;
  bookId?: string;
  title: string;
  count: number;
  coverImageUrl?: string | null;
  author?: string | null;
}

export interface HBarListProps {
  items: HBarItem[] | null;
  maxItems?: number;
  className?: string;
}

export function HBarList({
  items,
  maxItems = 5,
  className = "",
}: HBarListProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!items || items.length === 0) {
    return <ChartEmpty message="No borrowing records found for this period." />;
  }

  const displayed = items.slice(0, maxItems);
  const maxCount = Math.max(1, ...displayed.map((item) => item.count));

  const handleImageError = (id: string) => {
    setBrokenImages((prev) => ({ ...prev, [id]: true }));
  };

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && expandedId !== null) {
      e.preventDefault();
      setExpandedId(null);
    }
  };

  return (
    <div
      className={`chart-hbar-list ${className}`}
      role="list"
      onKeyDown={handleKeyDown}
      aria-label={`Ranked books: ${displayed
        .map((b, i) => `#${i + 1} ${b.title}: ${b.count} loans`)
        .join("; ")}`}
    >
      {displayed.map((item, index) => {
        const ratio = item.count / maxCount;
        const percentOfTop = Math.round(ratio * 100);
        const linkTo = `/staff/books?q=${encodeURIComponent(item.title)}`;
        const isImageBroken = brokenImages[item.id] || !item.coverImageUrl;
        const isExpanded = expandedId === item.id;

        return (
          <div
            key={item.id}
            className={`chart-hbar-item${isExpanded ? " is-expanded" : ""}`}
            role="listitem"
          >
            <button
              type="button"
              className="chart-hbar-row"
              onClick={() => toggleExpand(item.id)}
              aria-expanded={isExpanded}
              aria-label={`Rank ${index + 1}: ${item.title}, ${item.count} loans. Press Enter to ${isExpanded ? "collapse" : "expand"} details.`}
            >
              <span className={`chart-hbar-row__rank${index === 0 ? " is-top" : ""}`}>
                {String(index + 1).padStart(2, "0")}
              </span>

              <div className="chart-hbar-row__thumb" aria-hidden="true">
                {!isImageBroken && item.coverImageUrl ? (
                  <img
                    src={item.coverImageUrl}
                    alt=""
                    loading="lazy"
                    onError={() => handleImageError(item.id)}
                  />
                ) : (
                  <BookOpen size={15} />
                )}
              </div>

              <div className="chart-hbar-row__main">
                <span className="chart-hbar-row__title" title={item.title}>
                  {item.title}
                </span>
                <div className="chart-hbar-row__track" aria-hidden="true">
                  <motion.div
                    className={`chart-hbar-row__bar${index === 0 ? " is-top" : ""}`}
                    initial={reducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    style={{ width: `${Math.max(4, percentOfTop)}%`, transformOrigin: "left" }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.55,
                      delay: reducedMotion ? 0 : index * 0.04,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                  />
                </div>
              </div>

              <div className="chart-hbar-row__count">
                <strong>{item.count.toLocaleString()}</strong>
                <span>{item.count === 1 ? "loan" : "loans"}</span>
              </div>

              <ChevronDown
                size={16}
                className={`chart-hbar-row__chev${isExpanded ? " is-open" : ""}`}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.div
                  className="chart-hbar-row__detail"
                  initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
                >
                  <div className="chart-hbar-row__detail-inner">
                    <span className="chart-hbar-row__meta">
                      Rank #{index + 1} · <b>{item.count.toLocaleString()}</b>{" "}
                      {item.count === 1 ? "recorded loan" : "recorded loans"}
                    </span>
                    <Link to={linkTo} className="chart-hbar-row__link">
                      <span>Open in catalog</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
export default HBarList;
