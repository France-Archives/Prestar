import { useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { ACTIVITY_COLORS } from "./tokens";
import { ChartTooltip } from "./ChartTooltip";
import { ChartEmpty } from "./ChartEmpty";
import { formatDate } from "@/utils/formatDate";
import "./charts.css";

export interface HeatPoint {
  date: string;
  loansIssued: number;
  returns: number;
}

export interface HeatStripProps {
  days: HeatPoint[] | null;
  selectedDay?: string | null;
  onSelectDay?: (date: string | null) => void;
  hideTable?: boolean;
  className?: string;
}

export function HeatStrip({
  days,
  selectedDay = null,
  onSelectDay,
  hideTable = false,
  className = "",
}: HeatStripProps) {
  const [hoveredCell, setHoveredCell] = useState<{
    row: "Issued" | "Returns";
    date: string;
    value: number;
    x: number;
    y: number;
  } | null>(null);

  if (!days || days.length === 0) {
    return <ChartEmpty message="No daily activity data recorded." />;
  }

  const max = Math.max(1, ...days.flatMap((d) => [d.loansIssued, d.returns]));
  const totalIssued = days.reduce((sum, d) => sum + Math.max(0, d.loansIssued), 0);
  const totalReturns = days.reduce((sum, d) => sum + Math.max(0, d.returns), 0);
  const isAllZero = totalIssued === 0 && totalReturns === 0;
  const selectedPoint = selectedDay ? days.find((d) => d.date === selectedDay) ?? null : null;

  const rows = [
    { label: "Issued" as const, key: "loansIssued" as const, color: ACTIVITY_COLORS.issued.stroke },
    { label: "Returns" as const, key: "returns" as const, color: ACTIVITY_COLORS.returns.stroke },
  ];

  const updateHovered = (
    e: SyntheticEvent<HTMLButtonElement>,
    row: "Issued" | "Returns",
    date: string,
    value: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const parent = e.currentTarget.closest(".chart-heat-wrapper");
    const parentRect = parent?.getBoundingClientRect();
    const rawX = parentRect ? rect.left - parentRect.left + rect.width / 2 : rect.left;
    const clampedX = parentRect ? Math.max(76, Math.min(parentRect.width - 76, rawX)) : rawX;
    const y = parentRect ? Math.max(8, rect.top - parentRect.top - 10) : rect.top;
    setHoveredCell({ row, date, value, x: clampedX, y });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      setHoveredCell(null);
      onSelectDay?.(null);
    }
  };

  return (
    <div className={`chart-heat-wrapper ${className}`} onKeyDown={handleKeyDown}>
      {/* Shared summary bar matching Line view */}
      <div className="chart-activity-summary" aria-label="Heatmap summary">
        {selectedPoint ? (
          <>
            <span className="chart-activity-summary__day">{formatDate(selectedPoint.date)}:</span>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Issued:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--issued">
                {selectedPoint.loansIssued.toLocaleString()}
              </strong>
            </span>
            <span className="chart-activity-summary__sep" aria-hidden="true">·</span>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Returns:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--returns">
                {selectedPoint.returns.toLocaleString()}
              </strong>
            </span>
            {onSelectDay && (
              <button
                type="button"
                className="chart-activity-summary__clear"
                onClick={() => onSelectDay(null)}
              >
                Clear day
              </button>
            )}
          </>
        ) : (
          <>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Issued this week:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--issued">
                {totalIssued.toLocaleString()}
              </strong>
            </span>
            <span className="chart-activity-summary__sep" aria-hidden="true">·</span>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Returns this week:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--returns">
                {totalReturns.toLocaleString()}
              </strong>
            </span>
          </>
        )}
      </div>

      <div className="chart-heat-scroll">
        <div
          className="chart-heat"
          role="group"
          aria-label="Seven-day activity intensity matrix. Activate a cell to select a day."
        >
          {/* Days Header */}
          <div className="chart-heat__header">
            <span />
            {days.map((day, i) => {
              const isToday = i === days.length - 1;
              const isSelected = selectedDay === day.date;
              return (
                <span
                  key={day.date}
                  className={`chart-heat__day${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}`}
                >
                  {isToday ? "Today" : day.date.slice(5)}
                </span>
              );
            })}
          </div>

          {/* Rows: Issued & Returns */}
          {rows.map((row) => (
            <div key={row.label} className="chart-heat__row">
              <span className="chart-heat__row-label">{row.label}</span>

              {days.map((day, i) => {
                const val = day[row.key];
                const intensity = val === 0 ? 0.05 : 0.25 + (val / max) * 0.75;
                const isSelected = selectedDay === day.date;
                const isToday = i === days.length - 1;

                const bgColor =
                  val === 0
                    ? "var(--color-cream, #f5f3ea)"
                    : `color-mix(in srgb, ${row.color} ${Math.round(intensity * 100)}%, var(--color-paper, #fbfaf5))`;

                const textColor =
                  intensity > 0.55 && val > 0
                    ? "var(--color-paper, #fbfaf5)"
                    : "var(--color-forest-deep, #07352c)";

                return (
                  <button
                    key={day.date}
                    type="button"
                    className={`chart-heat__cell${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}`}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== "touch") {
                        updateHovered(e, row.label, day.date, val);
                      }
                    }}
                    onPointerLeave={() => setHoveredCell(null)}
                    onFocus={(e) => updateHovered(e, row.label, day.date, val)}
                    onBlur={() => setHoveredCell(null)}
                    onClick={(e) => {
                      const next = isSelected ? null : day.date;
                      onSelectDay?.(next);
                      if (next) {
                        updateHovered(e, row.label, day.date, val);
                      } else {
                        setHoveredCell(null);
                      }
                    }}
                    aria-label={`${row.label}, ${formatDate(day.date)}: ${val} loans. Press Enter to ${isSelected ? "clear" : "select"} day.`}
                    aria-pressed={isSelected}
                    style={{ backgroundColor: bgColor, color: textColor }}
                  >
                    <span>{val}</span>
                  </button>
                );
              })}
            </div>
          ))}

          {/* Legend Scale */}
          <div className="chart-heat__legend">
            <span>Intensity:</span>
            <span>0</span>
            <div className="chart-heat__swatches" aria-hidden="true">
              {[0.05, 0.35, 0.65, 0.95].map((level, i) => (
                <span
                  key={i}
                  style={{
                    backgroundColor: `color-mix(in srgb, var(--color-forest, #0b3d32) ${Math.round(level * 100)}%, var(--color-paper, #fbfaf5))`,
                  }}
                />
              ))}
            </div>
            <span>Max ({max})</span>
          </div>
        </div>
      </div>

      {/* Floating cell tooltip */}
      {hoveredCell && (
        <ChartTooltip x={hoveredCell.x} y={hoveredCell.y} visible={true}>
          <div className="chart-tooltip__title">{hoveredCell.row}</div>
          <div>{formatDate(hoveredCell.date)}</div>
          <div style={{ fontWeight: 700, marginTop: "2px" }}>
            {hoveredCell.value} {hoveredCell.value === 1 ? "loan" : "loans"}
          </div>
        </ChartTooltip>
      )}

      {isAllZero && (
        <p className="chart-activity-zero-note" role="status">
          No loans issued or returned in the last {days.length} days.
        </p>
      )}

      {!hideTable && (
        <details className="chart-accessible-data">
          <summary>View activity data</summary>
          <table>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Loans Issued</th>
                <th scope="col">Returns</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <th scope="row">{formatDate(d.date)}</th>
                  <td>{d.loansIssued}</td>
                  <td>{d.returns}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
export default HeatStrip;
