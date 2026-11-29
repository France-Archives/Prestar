import "./charts.css";

export interface LegendItem {
  key: string;
  label: string;
  color: string;
  count?: number;
  dimmed?: boolean;
  active?: boolean;
}

export interface ChartLegendProps {
  items: LegendItem[];
  onHover?: (key: string | null) => void;
  onClick?: (key: string) => void;
  className?: string;
}

export function ChartLegend({
  items,
  onHover,
  onClick,
  className = "",
}: ChartLegendProps) {
  return (
    <ul className={`chart-legend ${className}`} role="list">
      {items.map((item) => (
        <li key={item.key}>
          <button
            type="button"
            className={`chart-legend__item ${item.dimmed ? "is-dimmed" : ""} ${
              item.active ? "is-active" : ""
            }`}
            onMouseEnter={() => onHover?.(item.key)}
            onMouseLeave={() => onHover?.(null)}
            onFocus={() => onHover?.(item.key)}
            onBlur={() => onHover?.(null)}
            onClick={() => onClick?.(item.key)}
            aria-pressed={item.active}
            aria-label={`${item.label}${
              item.count !== undefined ? `: ${item.count.toLocaleString()}` : ""
            }`}
          >
            <span
              className="chart-legend__dot"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
            <span>{item.label}</span>
            {item.count !== undefined && (
              <b>{item.count.toLocaleString()}</b>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
export default ChartLegend;
