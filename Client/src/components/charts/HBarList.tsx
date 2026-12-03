import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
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
  const reducedMotion = useReducedMotion();
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  if (!items || items.length === 0) {
    return <ChartEmpty message="No borrowing records found for this period." />;
  }

  const displayed = items.slice(0, maxItems);
  const maxCount = Math.max(1, ...displayed.map((item) => item.count));

  const handleImageError = (id: string) => {
    setBrokenImages((prev) => ({ ...prev, [id]: true }));
  };

  return (
    <div
      className={`chart-hbar-list ${className}`}
      role="list"
      aria-label={`Ranked books: ${displayed
        .map((b, i) => `#${i + 1} ${b.title}: ${b.count} loans`)
        .join("; ")}`}
      style={{ display: "flex", flexDirection: "column", gap: "10px", width: "100%" }}
    >
      {displayed.map((item, index) => {
        const ratio = item.count / maxCount;
        const percentOfTop = Math.round(ratio * 100);
        const bookId = item.bookId ?? item.id;
        // Direct link to the book copies or catalog
        const linkTo = `/staff/books?q=${encodeURIComponent(item.title)}`;
        const isImageBroken = brokenImages[item.id] || !item.coverImageUrl;

        return (
          <Link
            key={item.id}
            to={linkTo}
            className="chart-hbar-row"
            role="listitem"
            style={{
              display: "grid",
              gridTemplateColumns: "24px 38px minmax(0, 1fr) 56px",
              alignItems: "center",
              gap: "10px",
              padding: "6px 8px",
              borderRadius: "12px",
              textDecoration: "none",
              color: "inherit",
              transition: "background-color 150ms ease, transform 150ms ease",
            }}
          >
            {/* Rank badge */}
            <span
              style={{
                fontFamily: "var(--font-serif, serif)",
                fontSize: "0.875rem",
                fontWeight: 700,
                color:
                  index === 0
                    ? "var(--color-amber-ink, #8c6430)"
                    : "var(--color-muted, #5e6c64)",
                textAlign: "center",
              }}
            >
              {String(index + 1).padStart(2, "0")}
            </span>

            {/* Thumbnail with clean error fallback */}
            <div
              style={{
                width: "36px",
                height: "46px",
                borderRadius: "6px",
                overflow: "hidden",
                flexShrink: 0,
                backgroundColor: "var(--color-forest, #0b3d32)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 2px 6px rgba(7, 53, 44, 0.15)",
              }}
            >
              {!isImageBroken && item.coverImageUrl ? (
                <img
                  src={item.coverImageUrl}
                  alt=""
                  loading="lazy"
                  onError={() => handleImageError(item.id)}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <BookOpen size={16} color="var(--color-paper, #fbfaf5)" aria-hidden="true" />
              )}
            </div>

            {/* Title & relative bar */}
            <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
              <span
                style={{
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  color: "var(--color-forest-deep, #07352c)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={item.title}
              >
                {item.title}
              </span>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  height: "6px",
                  borderRadius: "999px",
                  backgroundColor: "var(--color-line-soft, #e7e5d8)",
                  overflow: "hidden",
                }}
                aria-hidden="true"
              >
                <motion.div
                  style={{
                    height: "100%",
                    borderRadius: "999px",
                    backgroundColor:
                      index === 0
                        ? "var(--color-amber, #b98a4a)"
                        : "var(--color-forest, #0b3d32)",
                  }}
                  initial={reducedMotion ? false : { width: 0 }}
                  animate={{ width: `${Math.max(4, percentOfTop)}%` }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.6,
                    delay: reducedMotion ? 0 : index * 0.05,
                    ease: "easeOut",
                  }}
                />
              </div>
            </div>

            {/* Loan count */}
            <div style={{ textAlign: "right" }}>
              <strong
                style={{
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  color: "var(--color-forest-deep, #07352c)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {item.count.toLocaleString()}
              </strong>
              <div
                style={{
                  fontSize: "0.6875rem",
                  color: "var(--color-muted, #5e6c64)",
                  fontWeight: 500,
                }}
              >
                loans
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
export default HBarList;
