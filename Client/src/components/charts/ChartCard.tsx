import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { useInView } from "@/hooks/useInView";
import "./charts.css";

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  accent?: "gold" | "green";
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function ChartCard({
  title,
  subtitle,
  icon: Icon,
  accent = "gold",
  action,
  children,
  className = "",
}: ChartCardProps) {
  const { ref, isInView } = useInView<HTMLElement>();

  return (
    <section
      ref={ref}
      className={`chart-card chart-card--${accent} ${isInView ? "is-visible" : ""} ${className}`}
      aria-label={title}
    >
      <header className="chart-card__header">
        <div className="chart-card__heading-group">
          {Icon && (
            <div className="chart-card__icon-badge" aria-hidden="true">
              <Icon size={17} strokeWidth={2} />
            </div>
          )}
          <div className="chart-card__text">
            <h2 className="chart-card__title">{title}</h2>
            {subtitle && <p className="chart-card__subtitle">{subtitle}</p>}
          </div>
        </div>
        {action && <div className="chart-card__actions">{action}</div>}
      </header>
      <div className="chart-card__body">{children}</div>
    </section>
  );
}
export default ChartCard;
