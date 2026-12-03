import { useState } from "react";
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
  onSelectDay?: (date: string) => void;
  className?: string;
}

export function HeatStrip({
  days,
  selectedDay,
  onSelectDay,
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
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;

  const rows = [
    { label: "Issued", key: "loansIssued" as const, color: ACTIVITY_COLORS.issued.stroke },
    { label: "Returns", key: "returns" as const, color: ACTIVITY_COLORS.returns.stroke },
  ];

  const handlePointerEnter = (
    e: React.SyntheticEvent<HTMLButtonElement>, // pointer or keyboard focus; only currentTarget is read
    row: "Issued" | "Returns",
    date: string,
    value: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const parentRect = e.currentTarget.closest(".chart-heat-wrapper")?.getBoundingClientRect();
    const x = parentRect ? rect.left - parentRect.left + rect.width / 2 - 40 : rect.left;
    const y = parentRect ? rect.top - parentRect.top - 46 : rect.top;
    setHoveredCell({ row, date, value, x, y });
    if (onSelectDay) {
      onSelectDay(date);
    }
  };

  return (
    <div
      className={`chart-heat-wrapper ${className}`}
      style={{ position: "relative", width: "100%", overflowX: "auto", paddingBottom: "4px" }}
    >
      <div
        className="chart-heat"
        role="group"
        aria-label="Seven-day activity intensity table. Click a cell to inspect."
        style={{ minWidth: "320px", width: "100%" }}
      >
        {/* Days Header */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "68px repeat(7, minmax(32px, 1fr))",
            gap: "6px",
            alignItems: "end",
            marginBottom: "6px",
            fontSize: "0.71875rem",
            color: "var(--color-muted, #5e6c64)",
            textAlign: "center",
          }}
        >
          <span />
          {days.map((day) => {
            const isToday = day.date === todayStr;
            return (
              <span
                key={day.date}
                style={{
                  fontWeight: isToday ? 800 : 600,
                  color: isToday
                    ? "var(--color-amber-ink, #8c6430)"
                    : "inherit",
                }}
              >
                {isToday ? "Today" : day.date.slice(5)}
              </span>
            );
          })}
        </div>

        {/* Rows: Issued & Returns */}
        {rows.map((row) => (
          <div
            key={row.label}
            style={{
              display: "grid",
              gridTemplateColumns: "68px repeat(7, minmax(32px, 1fr))",
              gap: "6px",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 700,
                color: "var(--color-forest-deep, #07352c)",
              }}
            >
              {row.label}
            </span>

            {days.map((day) => {
              const val = day[row.key];
              const intensity = val === 0 ? 0.05 : 0.25 + (val / max) * 0.75;
              const isSelected = selectedDay === day.date;
              const isToday = day.date === todayStr;

              // Color background blend:
              // 0 -> #f5f3ea
              // >0 -> blend towards forest green or warm amber
              const bgColor =
                val === 0
                  ? "var(--color-cream, #f5f3ea)"
                  : `color-mix(in srgb, ${row.color} ${Math.round(
                      intensity * 100
                    )}%, var(--color-paper, #fbfaf5))`;

              const textColor =
                intensity > 0.55 && val > 0
                  ? "#ffffff"
                  : "var(--color-forest-deep, #07352c)";

              return (
                <button
                  key={day.date}
                  type="button"
                  onPointerEnter={(e) =>
                    handlePointerEnter(e, row.label as "Issued" | "Returns", day.date, val)
                  }
                  onPointerLeave={() => setHoveredCell(null)}
                  onFocus={(e) =>
                    handlePointerEnter(e, row.label as "Issued" | "Returns", day.date, val)
                  }
                  onBlur={() => setHoveredCell(null)}
                  onClick={() => onSelectDay?.(day.date)}
                  aria-label={`${row.label}, ${formatDate(day.date)}: ${val} loans`}
                  aria-pressed={isSelected}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: "48px",
                    borderRadius: "10px",
                    border: isSelected
                      ? "2px solid var(--color-amber, #b98a4a)"
                      : isToday
                      ? "1px solid var(--color-line, #dad8ca)"
                      : "1px solid transparent",
                    backgroundColor: bgColor,
                    color: textColor,
                    cursor: "pointer",
                    transition:
                      "transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease",
                    padding: "4px",
                  }}
                >
                  <span
                    style={{
                      fontSize: "0.875rem",
                      fontWeight: 700,
                      fontVariantNumeric: "tabular-nums",
                      lineHeight: 1,
                    }}
                  >
                    {val}
                  </span>
                </button>
              );
            })}
          </div>
        ))}

        {/* Legend Scale */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: "8px",
            marginTop: "6px",
            fontSize: "0.6875rem",
            color: "var(--color-muted, #5e6c64)",
            fontWeight: 600,
          }}
        >
          <span>Intensity:</span>
          <span>0</span>
          <div
            style={{
              display: "flex",
              gap: "3px",
              alignItems: "center",
            }}
          >
            {[0.05, 0.35, 0.65, 0.95].map((level, i) => (
              <span
                key={i}
                style={{
                  width: "12px",
                  height: "12px",
                  borderRadius: "3px",
                  backgroundColor: `color-mix(in srgb, var(--color-forest, #0b3d32) ${Math.round(
                    level * 100
                  )}%, var(--color-paper, #fbfaf5))`,
                }}
              />
            ))}
          </div>
          <span>Max ({max})</span>
        </div>
      </div>

      {/* Floating cell tooltip */}
      {hoveredCell && (
        <ChartTooltip x={hoveredCell.x} y={hoveredCell.y} visible={true}>
          <div className="chart-tooltip__title">{hoveredCell.row} Activity</div>
          <div>{formatDate(hoveredCell.date)}</div>
          <div style={{ fontWeight: 700, marginTop: "2px" }}>
            {hoveredCell.value} loans {hoveredCell.row.toLowerCase()}
          </div>
        </ChartTooltip>
      )}

      {/* Accessible data table */}
      <details className="chart-accessible-data">
        <summary>View heat intensity data</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Issued</th>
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
    </div>
  );
}
export default HeatStrip;
