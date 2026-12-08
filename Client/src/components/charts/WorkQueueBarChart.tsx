import { useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, type LucideIcon } from "lucide-react";
import { ChartEmpty } from "./ChartEmpty";
import "./charts.css";

export interface WorkQueueItem {
  key: string;
  label: string;
  count: number;
  to: string;
  color: string;
  icon: LucideIcon;
}

export interface WorkQueueBarChartProps {
  items: WorkQueueItem[];
  className?: string;
}

/**
 * Clickable horizontal bar chart comparing circulation work queues (+ Pending COR).
 * Each bar navigates directly to its work queue page.
 */
export function WorkQueueBarChart({ items, className = "" }: WorkQueueBarChartProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const total = items.reduce((sum, item) => sum + Math.max(0, item.count), 0);

  if (items.length === 0 || total === 0) {
    return <ChartEmpty message="All work queues are currently clear." />;
  }

  const maxCount = Math.max(1, ...items.map((item) => Math.max(0, item.count)));
  const activeItem = hoveredKey ? items.find((i) => i.key === hoveredKey) ?? null : null;

  return (
    <div className={`wq-bars ${className}`.trim()}>
      <div className="wq-bars__status" role="status">
        {activeItem ? (
          <span>
            <strong>{activeItem.label}</strong>: {activeItem.count.toLocaleString()} (
            {Math.round((activeItem.count / total) * 100)}% of open workload)
          </span>
        ) : (
          <span>{total.toLocaleString()} total items across queues — click a bar to open.</span>
        )}
      </div>

      <ul className="wq-bars__list" aria-label="Work queue comparison">
        {items.map((item, idx) => {
          const count = Math.max(0, item.count);
          const widthPct = count === 0 ? 0 : Math.max(4, Math.round((count / maxCount) * 100));
          const Icon = item.icon;
          const isActive = hoveredKey === item.key;

          return (
            <li key={item.key}>
              <Link
                to={item.to}
                className={`wq-bars__row${isActive ? " is-active" : ""}`}
                onPointerEnter={() => setHoveredKey(item.key)}
                onPointerLeave={() => setHoveredKey(null)}
                onFocus={() => setHoveredKey(item.key)}
                onBlur={() => setHoveredKey(null)}
              >
                <div className="wq-bars__row-head">
                  <span className="wq-bars__label">
                    <Icon size={15} strokeWidth={1.9} aria-hidden="true" style={{ color: item.color }} />
                    <span>{item.label}</span>
                  </span>
                  <span className="wq-bars__val">
                    <strong>{count.toLocaleString()}</strong>
                    <ArrowRight size={13} aria-hidden="true" />
                  </span>
                </div>
                <div className="wq-bars__track" aria-hidden="true">
                  <motion.div
                    className="wq-bars__fill"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: item.color,
                      transformOrigin: "left",
                    }}
                    initial={reducedMotion ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.55,
                      delay: reducedMotion ? 0 : idx * 0.05,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                  />
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default WorkQueueBarChart;
