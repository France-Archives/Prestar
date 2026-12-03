import { useState, useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ACTIVITY_COLORS } from "./tokens";
import { ChartTooltip } from "./ChartTooltip";
import { ChartEmpty } from "./ChartEmpty";
import { formatDate } from "@/utils/formatDate";
import "./charts.css";

export interface ActivityPoint {
  date: string;
  loansIssued: number;
  returns: number;
}

export type SeriesMode = "Both" | "Issued" | "Returns";

export interface AreaLineChartProps {
  data: ActivityPoint[] | null;
  selectedDay?: string | null;
  onSelectDay?: (date: string) => void;
  className?: string;
}

export function AreaLineChart({
  data,
  selectedDay,
  onSelectDay,
  className = "",
}: AreaLineChartProps) {
  const [mode, setMode] = useState<SeriesMode>("Both");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const reducedMotion = useReducedMotion();
  const gradIssuedId = useId();
  const gradReturnsId = useId();

  if (!data || data.length === 0) {
    return <ChartEmpty message="No activity recorded for this period." />;
  }

  // Determine active index
  const activeIdx =
    hoveredIdx !== null
      ? hoveredIdx
      : selectedDay
      ? data.findIndex((d) => d.date === selectedDay)
      : null;

  // SVG Geometry
  const width = 640;
  const height = 220;
  const padLeft = 40;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 34;

  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.loansIssued, d.returns])
  );

  const stepX = chartW / Math.max(1, data.length - 1);

  const getPoints = (key: "loansIssued" | "returns") =>
    data.map((d, i) => {
      const x = padLeft + i * stepX;
      const y = padTop + chartH - (d[key] / maxVal) * chartH;
      return { x, y, value: d[key], date: d.date };
    });

  const issuedPoints = getPoints("loansIssued");
  const returnsPoints = getPoints("returns");

  // Smooth bezier spline
  const createSmoothPath = (pts: { x: number; y: number }[]) => {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    return pts.reduce((acc, pt, i, arr) => {
      if (i === 0) return `M ${pt.x} ${pt.y}`;
      const prev = arr[i - 1];
      const cx = (prev.x + pt.x) / 2;
      return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
    }, "");
  };

  const lineIssued = createSmoothPath(issuedPoints);
  const lineReturns = createSmoothPath(returnsPoints);

  const areaIssued = `${lineIssued} L ${padLeft + chartW} ${padTop + chartH} L ${padLeft} ${
    padTop + chartH
  } Z`;
  const areaReturns = `${lineReturns} L ${padLeft + chartW} ${padTop + chartH} L ${padLeft} ${
    padTop + chartH
  } Z`;

  // Grid ticks
  const yTicks = [0, Math.round(maxVal / 2), maxVal];

  // Hover crosshair info
  const activePoint = activeIdx !== null && activeIdx >= 0 ? data[activeIdx] : null;
  const prevPoint = activeIdx !== null && activeIdx > 0 ? data[activeIdx - 1] : null;

  const issuedDelta =
    activePoint && prevPoint ? activePoint.loansIssued - prevPoint.loansIssued : 0;
  const returnsDelta =
    activePoint && prevPoint ? activePoint.returns - prevPoint.returns : 0;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clampedX = Math.max(padLeft, Math.min(padLeft + chartW, clientX));
    const idx = Math.min(
      data.length - 1,
      Math.max(0, Math.round((clampedX - padLeft) / stepX))
    );
    setHoveredIdx(idx);
    setTooltipPos({ x: clampedX, y: e.clientY - rect.top - 10 });
    if (onSelectDay) {
      onSelectDay(data[idx].date);
    }
  };

  return (
    <div className={`chart-area-line ${className}`} style={{ width: "100%", position: "relative" }}>
      {/* Top Controls: Series Mode Toggle */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "12px",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div className="chart-toggle-group" role="tablist" aria-label="Series display filter">
          {(["Both", "Issued", "Returns"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`chart-toggle-btn ${mode === m ? "is-active" : ""}`}
              onClick={() => setMode(m)}
              role="tab"
              aria-selected={mode === m}
            >
              {m}
            </button>
          ))}
        </div>

        {/* Legend dots */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "0.75rem" }}>
          {(mode === "Both" || mode === "Issued") && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  width: "9px",
                  height: "9px",
                  borderRadius: "50%",
                  backgroundColor: ACTIVITY_COLORS.issued.stroke,
                }}
              />
              <span style={{ fontWeight: 600, color: "var(--color-forest-deep, #07352c)" }}>
                Issued
              </span>
            </span>
          )}
          {(mode === "Both" || mode === "Returns") && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <span
                style={{
                  width: "9px",
                  height: "9px",
                  borderRadius: "50%",
                  backgroundColor: ACTIVITY_COLORS.returns.stroke,
                }}
              />
              <span style={{ fontWeight: 600, color: "var(--color-amber-ink, #8c6430)" }}>
                Returns
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Main SVG Visualization */}
      <div style={{ position: "relative", width: "100%" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: "100%", height: "auto", overflow: "visible" }}
          role="img"
          aria-label={`Activity line chart showing loans issued and returns over ${data.length} days.`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={gradIssuedId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACTIVITY_COLORS.issued.stroke} stopOpacity="0.25" />
              <stop offset="100%" stopColor={ACTIVITY_COLORS.issued.stroke} stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id={gradReturnsId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACTIVITY_COLORS.returns.stroke} stopOpacity="0.28" />
              <stop offset="100%" stopColor={ACTIVITY_COLORS.returns.stroke} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Grid horizontal lines */}
          {yTicks.map((tick) => {
            const y = padTop + chartH - (tick / maxVal) * chartH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + chartW}
                  y2={y}
                  stroke="var(--color-line-soft, #e7e5d8)"
                  strokeDasharray="4 4"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--color-muted, #5e6c64)"
                  fontSize="11"
                  fontWeight="600"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Area Fills */}
          {(mode === "Both" || mode === "Issued") && (
            <path d={areaIssued} fill={`url(#${gradIssuedId})`} />
          )}
          {(mode === "Both" || mode === "Returns") && (
            <path d={areaReturns} fill={`url(#${gradReturnsId})`} />
          )}

          {/* Lines */}
          {(mode === "Both" || mode === "Issued") && (
            <motion.path
              d={lineIssued}
              fill="none"
              stroke={ACTIVITY_COLORS.issued.stroke}
              strokeWidth="2.5"
              strokeLinecap="round"
              initial={reducedMotion ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.8, ease: "easeOut" }}
            />
          )}
          {(mode === "Both" || mode === "Returns") && (
            <motion.path
              d={lineReturns}
              fill="none"
              stroke={ACTIVITY_COLORS.returns.stroke}
              strokeWidth="2.5"
              strokeLinecap="round"
              initial={reducedMotion ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.8, ease: "easeOut" }}
            />
          )}

          {/* X Axis labels */}
          {data.map((d, i) => {
            const x = padLeft + i * stepX;
            const isToday = i === data.length - 1;
            const isHovered = activeIdx === i;
            return (
              <text
                key={d.date}
                x={x}
                y={height - 10}
                textAnchor="middle"
                fill={
                  isHovered
                    ? "var(--color-forest-deep, #07352c)"
                    : "var(--color-muted, #5e6c64)"
                }
                fontSize={isHovered ? "11.5" : "11"}
                fontWeight={isHovered || isToday ? "700" : "500"}
              >
                {isToday ? "Today" : d.date.slice(5)}
              </text>
            );
          })}

          {/* Crosshair indicator */}
          {activeIdx !== null && activeIdx >= 0 && (
            <g pointerEvents="none">
              <line
                x1={padLeft + activeIdx * stepX}
                y1={padTop}
                x2={padLeft + activeIdx * stepX}
                y2={padTop + chartH}
                stroke="var(--color-amber, #b98a4a)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              {(mode === "Both" || mode === "Issued") && (
                <circle
                  cx={issuedPoints[activeIdx].x}
                  cy={issuedPoints[activeIdx].y}
                  r="5"
                  fill={ACTIVITY_COLORS.issued.stroke}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              )}
              {(mode === "Both" || mode === "Returns") && (
                <circle
                  cx={returnsPoints[activeIdx].x}
                  cy={returnsPoints[activeIdx].y}
                  r="5"
                  fill={ACTIVITY_COLORS.returns.stroke}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              )}
            </g>
          )}
        </svg>

        {/* Floating Tooltip */}
        {activePoint && (
          <ChartTooltip
            x={tooltipPos.x}
            y={tooltipPos.y}
            visible={hoveredIdx !== null}
          >
            <div className="chart-tooltip__title">{formatDate(activePoint.date)}</div>
            {(mode === "Both" || mode === "Issued") && (
              <div className="chart-tooltip__row">
                <span
                  style={{
                    width: "7px",
                    height: "7px",
                    borderRadius: "50%",
                    backgroundColor: ACTIVITY_COLORS.issued.stroke,
                  }}
                />
                <span>Issued: <b>{activePoint.loansIssued}</b></span>
                {prevPoint && (
                  <span
                    className={`chart-tooltip__delta ${
                      issuedDelta >= 0 ? "chart-tooltip__delta--up" : "chart-tooltip__delta--down"
                    }`}
                  >
                    ({issuedDelta >= 0 ? `+${issuedDelta}` : issuedDelta} vs prev)
                  </span>
                )}
              </div>
            )}
            {(mode === "Both" || mode === "Returns") && (
              <div className="chart-tooltip__row">
                <span
                  style={{
                    width: "7px",
                    height: "7px",
                    borderRadius: "50%",
                    backgroundColor: ACTIVITY_COLORS.returns.stroke,
                  }}
                />
                <span>Returns: <b>{activePoint.returns}</b></span>
                {prevPoint && (
                  <span
                    className={`chart-tooltip__delta ${
                      returnsDelta >= 0 ? "chart-tooltip__delta--up" : "chart-tooltip__delta--down"
                    }`}
                  >
                    ({returnsDelta >= 0 ? `+${returnsDelta}` : returnsDelta} vs prev)
                  </span>
                )}
              </div>
            )}
          </ChartTooltip>
        )}
      </div>

      {/* Accessible data table */}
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
            {data.map((d) => (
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
export default AreaLineChart;
