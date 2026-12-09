import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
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
  onSelectDay?: (date: string | null) => void;
  hideTable?: boolean;
  periodLabel?: string;
  emptyOnZero?: boolean;
  emptyMessage?: string;
  className?: string;
}

const DRAW_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/** Whole-number Y-axis scale with a minimum ceiling of 5 so all-zero weeks stay readable. */
function buildYAxis(rawMax: number): { yMax: number; yTicks: number[] } {
  if (rawMax <= 5) {
    return { yMax: 5, yTicks: [0, 1, 2, 3, 4, 5] };
  }
  const roughStep = rawMax / 5;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalized = roughStep / magnitude;
  const niceFactor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const step = Math.max(1, Math.round(niceFactor * magnitude));
  const yMax = Math.ceil(rawMax / step) * step;
  const yTicks: number[] = [];
  for (let v = 0; v <= yMax; v += step) {
    yTicks.push(v);
  }
  return { yMax, yTicks };
}

function createLinearPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  return pts
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");
}

function formatShortAxisDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (monthIdx >= 0 && monthIdx < 12 && Number.isFinite(day)) {
    return `${monthNames[monthIdx]} ${day}`;
  }
  return isoDate.slice(5);
}

export function AreaLineChart({
  data,
  selectedDay = null,
  onSelectDay,
  hideTable = false,
  periodLabel = "this week",
  emptyOnZero = false,
  emptyMessage = "No loans issued or returned during this period.",
  className = "",
}: AreaLineChartProps) {
  const [mode, setMode] = useState<SeriesMode>("Both");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [containerWidth, setContainerWidth] = useState<number>(640);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reducedMotion = Boolean(useReducedMotion());
  const gradIssuedId = useId();
  const gradReturnsId = useId();

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    setContainerWidth(el.clientWidth || 640);
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!data || data.length === 0) {
    return <ChartEmpty message="No activity recorded for this period." />;
  }

  const totalIssued = data.reduce((sum, d) => sum + Math.max(0, d.loansIssued), 0);
  const totalReturns = data.reduce((sum, d) => sum + Math.max(0, d.returns), 0);
  const isAllZero = totalIssued === 0 && totalReturns === 0;

  if (emptyOnZero && isAllZero) {
    return <ChartEmpty message={emptyMessage} />;
  }

  const selectedIdx = selectedDay ? data.findIndex((d) => d.date === selectedDay) : -1;
  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx >= 0 ? selectedIdx : null;

  // Responsive SVG geometry
  const isCompact = containerWidth < 420;
  const width = Math.max(300, Math.round(containerWidth));
  const height = isCompact ? 205 : 230;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 34;

  const chartW = Math.max(1, width - padLeft - padRight);
  const chartH = Math.max(1, height - padTop - padBottom);
  const baselineY = padTop + chartH;

  const rawMax = Math.max(0, ...data.flatMap((d) => [Math.max(0, d.loansIssued), Math.max(0, d.returns)]));
  const { yMax, yTicks } = buildYAxis(rawMax);

  const stepX = data.length > 1 ? chartW / (data.length - 1) : 0;

  const getPoints = (key: "loansIssued" | "returns") =>
    data.map((d, i) => {
      const value = Math.max(0, d[key]);
      const x = data.length > 1 ? padLeft + i * stepX : padLeft + chartW / 2;
      const y = baselineY - (value / yMax) * chartH;
      return { x, y, value, date: d.date };
    });

  const issuedPoints = getPoints("loansIssued");
  const returnsPoints = getPoints("returns");

  const lineIssued = createLinearPath(issuedPoints);
  const lineReturns = createLinearPath(returnsPoints);

  const buildAreaPath = (linePath: string, pts: { x: number; y: number }[]) => {
    if (!linePath || pts.length < 2) return "";
    return `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
  };

  const areaIssued = buildAreaPath(lineIssued, issuedPoints);
  const areaReturns = buildAreaPath(lineReturns, returnsPoints);

  const showIssued = mode === "Both" || mode === "Issued";
  const showReturns = mode === "Both" || mode === "Returns";

  const activePoint = activeIdx !== null && activeIdx >= 0 ? data[activeIdx] : null;
  const prevPoint = activeIdx !== null && activeIdx > 0 ? data[activeIdx - 1] : null;
  const issuedDelta = activePoint && prevPoint ? activePoint.loansIssued - prevPoint.loansIssued : 0;
  const returnsDelta = activePoint && prevPoint ? activePoint.returns - prevPoint.returns : 0;

  const indexFromClientX = (rect: DOMRect, clientX: number) => {
    const relX = clientX - rect.left;
    const svgX = (relX / rect.width) * width;
    const clampedSvgX = Math.max(padLeft, Math.min(padLeft + chartW, svgX));
    return data.length > 1
      ? Math.min(data.length - 1, Math.max(0, Math.round((clampedSvgX - padLeft) / stepX)))
      : 0;
  };

  const updateTooltipForIndex = (rect: DOMRect, idx: number, clientY?: number) => {
    const ptX = (issuedPoints[idx].x / width) * rect.width;
    const clampedTipX = Math.max(82, Math.min(rect.width - 82, ptX));
    const tipY = clientY !== undefined ? Math.max(12, Math.min(rect.height - 20, clientY - rect.top - 10)) : 28;
    setTooltipPos({ x: clampedTipX, y: tipY });
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const idx = indexFromClientX(rect, e.clientX);
    setHoveredIdx(idx);
    updateTooltipForIndex(rect, idx, e.clientY);
  };

  const handleSvgClick = (e: ReactPointerEvent<SVGSVGElement> | ReactMouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const idx = indexFromClientX(rect, e.clientX);
    const clickedDate = data[idx].date;
    updateTooltipForIndex(rect, idx, e.clientY);
    if (onSelectDay) {
      onSelectDay(selectedDay === clickedDate ? null : clickedDate);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      setHoveredIdx(null);
      onSelectDay?.(null);
    }
  };

  const shouldShowXLabel = (idx: number) => {
    if (idx === 0 || idx === data.length - 1 || idx === activeIdx) return true;
    if (data.length > 10) {
      const targetTicks = isCompact ? 5 : 7;
      const interval = Math.max(2, Math.ceil((data.length - 1) / (targetTicks - 1)));
      if (data.length - 1 - idx < Math.floor(interval / 2)) return false;
      return idx % interval === 0;
    }
    if (!isCompact) return true;
    return idx % 2 === 0;
  };

  const showTooltip = activePoint !== null && (hoveredIdx !== null || selectedIdx >= 0);

  return (
    <div ref={wrapRef} className={`chart-area-line ${className}`} onKeyDown={handleKeyDown}>
      {/* Weekly or selected-day real-data summary */}
      <div className="chart-activity-summary" aria-label="Activity summary">
        {activePoint ? (
          <>
            <span className="chart-activity-summary__day">{formatDate(activePoint.date)}:</span>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Issued:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--issued">
                {activePoint.loansIssued.toLocaleString()}
              </strong>
            </span>
            <span className="chart-activity-summary__sep" aria-hidden="true">·</span>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Returns:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--returns">
                {activePoint.returns.toLocaleString()}
              </strong>
            </span>
            {selectedDay && onSelectDay && (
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
              <span className="chart-activity-summary__label">Issued {periodLabel}:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--issued">
                {totalIssued.toLocaleString()}
              </strong>
            </span>
            <span className="chart-activity-summary__sep" aria-hidden="true">·</span>
            <span className="chart-activity-summary__item">
              <span className="chart-activity-summary__label">Returns {periodLabel}:</span>{" "}
              <strong className="chart-activity-summary__val chart-activity-summary__val--returns">
                {totalReturns.toLocaleString()}
              </strong>
            </span>
          </>
        )}
      </div>

      {/* Controls: Series toggle + non-color-only legend */}
      <div className="chart-activity-controls">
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

        <div className="chart-activity-legend" aria-label="Series legend">
          {showIssued && (
            <span className="chart-activity-legend__item chart-activity-legend__item--issued">
              <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden="true">
                <line x1="1" y1="5" x2="19" y2="5" stroke={ACTIVITY_COLORS.issued.stroke} strokeWidth="2.2" />
                <circle cx="10" cy="5" r="3" fill={ACTIVITY_COLORS.issued.stroke} />
              </svg>
              <span>Issued</span>
            </span>
          )}
          {showReturns && (
            <span className="chart-activity-legend__item chart-activity-legend__item--returns">
              <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden="true">
                <line
                  x1="1"
                  y1="5"
                  x2="19"
                  y2="5"
                  stroke={ACTIVITY_COLORS.returns.stroke}
                  strokeWidth="2.2"
                  strokeDasharray="4 3"
                />
                <rect
                  x="7.2"
                  y="2.2"
                  width="5.6"
                  height="5.6"
                  transform="rotate(45 10 5)"
                  fill="var(--color-paper, #fbfaf5)"
                  stroke={ACTIVITY_COLORS.returns.stroke}
                  strokeWidth="1.8"
                />
              </svg>
              <span>Returns</span>
            </span>
          )}
        </div>
      </div>

      {/* Main SVG Line Graph */}
      <div className="chart-activity-canvas">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="chart-activity-svg"
          role="img"
          aria-label={`Line graph of loans issued and returns over the last ${data.length} days. Issued this week: ${totalIssued}. Returns this week: ${totalReturns}.`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoveredIdx(null)}
          onClick={handleSvgClick}
        >
          <defs>
            <linearGradient id={gradIssuedId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACTIVITY_COLORS.issued.stroke} stopOpacity="0.14" />
              <stop offset="100%" stopColor={ACTIVITY_COLORS.issued.stroke} stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={gradReturnsId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={ACTIVITY_COLORS.returns.stroke} stopOpacity="0.15" />
              <stop offset="100%" stopColor={ACTIVITY_COLORS.returns.stroke} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal dashed gridlines & whole-number Y-axis ticks */}
          {yTicks.map((tick) => {
            const y = baselineY - (tick / yMax) * chartH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + chartW}
                  y2={y}
                  stroke="var(--color-line, #dad8ca)"
                  strokeOpacity={tick === 0 ? "0.95" : "0.65"}
                  strokeDasharray={tick === 0 ? undefined : "3 4"}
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

          {/* Subtle vertical hover/selected cursor line */}
          {activeIdx !== null && activeIdx >= 0 && (
            <line
              x1={issuedPoints[activeIdx].x}
              y1={padTop}
              x2={issuedPoints[activeIdx].x}
              y2={baselineY}
              stroke="var(--color-amber, #b98a4a)"
              strokeOpacity="0.7"
              strokeWidth="1.25"
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          )}

          {/* Soft gradient area fills */}
          {showIssued && areaIssued && (
            <motion.path
              d={areaIssued}
              fill={`url(#${gradIssuedId})`}
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.45, ease: DRAW_EASE }}
            />
          )}
          {showReturns && areaReturns && (
            <motion.path
              d={areaReturns}
              fill={`url(#${gradReturnsId})`}
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.45, ease: DRAW_EASE }}
            />
          )}

          {/* Distinct lines: Issued = solid dark green; Returns = dashed gold */}
          {showIssued && lineIssued && (
            <motion.path
              d={lineIssued}
              fill="none"
              stroke={ACTIVITY_COLORS.issued.stroke}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reducedMotion ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.55, ease: DRAW_EASE }}
            />
          )}
          {showReturns && lineReturns && (
            <motion.path
              d={lineReturns}
              fill="none"
              stroke={ACTIVITY_COLORS.returns.stroke}
              strokeWidth="2.4"
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reducedMotion ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.55, ease: DRAW_EASE }}
            />
          )}

          {/* Data point markers + keyboard-accessible focus targets */}
          {showIssued &&
            issuedPoints.map((pt, i) => {
              const isHighlighted = activeIdx === i;
              return (
                <g key={`issued-${pt.date}`} pointerEvents="none">
                  {isHighlighted && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="10"
                      fill={ACTIVITY_COLORS.issued.stroke}
                      fillOpacity="0.16"
                    />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHighlighted ? "5.2" : "3.4"}
                    fill={ACTIVITY_COLORS.issued.stroke}
                    stroke="var(--color-paper, #fbfaf5)"
                    strokeWidth={isHighlighted ? "2" : "1.5"}
                  />
                </g>
              );
            })}

          {showReturns &&
            returnsPoints.map((pt, i) => {
              const isHighlighted = activeIdx === i;
              const size = isHighlighted ? 7.6 : 5.4;
              const half = size / 2;
              return (
                <g key={`returns-${pt.date}`} pointerEvents="none">
                  {isHighlighted && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="10"
                      fill={ACTIVITY_COLORS.returns.stroke}
                      fillOpacity="0.2"
                    />
                  )}
                  <rect
                    x={pt.x - half}
                    y={pt.y - half}
                    width={size}
                    height={size}
                    transform={`rotate(45 ${pt.x} ${pt.y})`}
                    fill="var(--color-paper, #fbfaf5)"
                    stroke={ACTIVITY_COLORS.returns.stroke}
                    strokeWidth={isHighlighted ? "2.2" : "1.8"}
                  />
                </g>
              );
            })}

          {/* Invisible keyboard/tap hit columns per day */}
          {data.map((d, i) => {
            const colW = Math.max(24, stepX || chartW);
            const x = issuedPoints[i].x - colW / 2;
            const isSelected = selectedDay === d.date;
            return (
              <rect
                key={`hit-${d.date}`}
                x={Math.max(padLeft, x)}
                y={padTop}
                width={colW}
                height={chartH}
                fill="transparent"
                tabIndex={0}
                role="button"
                aria-pressed={isSelected}
                aria-label={`${formatDate(d.date)}: ${d.loansIssued} issued, ${d.returns} returned. Press Enter to ${isSelected ? "clear" : "select"} day.`}
                onFocus={(e) => {
                  setHoveredIdx(i);
                  const svgRect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                  if (svgRect) updateTooltipForIndex(svgRect, i);
                }}
                onBlur={() => setHoveredIdx(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectDay?.(isSelected ? null : d.date);
                  }
                }}
              />
            );
          })}

          {/* X-axis labels (Today at the end; thins automatically on narrow screens) */}
          {data.map((d, i) => {
            if (!shouldShowXLabel(i)) return null;
            const x = issuedPoints[i].x;
            const isToday = i === data.length - 1;
            const isHighlighted = activeIdx === i;
            return (
              <text
                key={d.date}
                x={x}
                y={height - 10}
                textAnchor={i === 0 ? "start" : isToday ? "end" : "middle"}
                fill={
                  isHighlighted || isToday
                    ? "var(--color-forest-deep, #07352c)"
                    : "var(--color-muted, #5e6c64)"
                }
                fontSize={isHighlighted ? "11.5" : "11"}
                fontWeight={isHighlighted || isToday ? "700" : "500"}
              >
                {isToday ? "Today" : formatShortAxisDate(d.date)}
              </text>
            );
          })}
        </svg>

        {/* Floating Tooltip (works on hover AND tap/selected day) */}
        {activePoint && (
          <ChartTooltip x={tooltipPos.x} y={tooltipPos.y} visible={showTooltip}>
            <div className="chart-tooltip__title">{formatDate(activePoint.date)}</div>
            {showIssued && (
              <div className="chart-tooltip__row">
                <span className="chart-tooltip__swatch chart-tooltip__swatch--issued" aria-hidden="true" />
                <span>
                  Issued: <b>{activePoint.loansIssued}</b>
                </span>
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
            {showReturns && (
              <div className="chart-tooltip__row">
                <span className="chart-tooltip__swatch chart-tooltip__swatch--returns" aria-hidden="true" />
                <span>
                  Returns: <b>{activePoint.returns}</b>
                </span>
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

      {/* All-zero calm note */}
      {isAllZero && (
        <p className="chart-activity-zero-note" role="status">
          No loans issued or returned in the last {data.length} days.
        </p>
      )}

      {/* Accessible data table fallback */}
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
      )}
    </div>
  );
}
export default AreaLineChart;
