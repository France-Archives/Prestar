import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import "./charts.css";

export interface SparklineProps {
  data: number[];
  color?: string;
  fillColor?: string;
  width?: number;
  height?: number;
  ariaLabel?: string;
  className?: string;
}

export function Sparkline({
  data,
  color = "var(--color-reading-forest, #0b3d32)",
  fillColor,
  width = 80,
  height = 32,
  ariaLabel,
  className = "",
}: SparklineProps) {
  const gradientId = useId();
  const reducedMotion = useReducedMotion();

  if (!data || data.length < 2) {
    return null;
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const paddingY = 4;
  const usableH = height - paddingY * 2;
  const stepX = width / (data.length - 1);

  const points = data.map((val, idx) => {
    const x = idx * stepX;
    const y = height - paddingY - ((val - min) / range) * usableH;
    return { x, y };
  });

  const linePath = points.reduce(
    (acc, pt, idx) => (idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`),
    ""
  );

  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
  const lastPoint = points[points.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`chart-sparkline ${className}`}
      width={width}
      height={height}
      role="img"
      aria-label={ariaLabel ?? `Trend: ${data.join(", ")}`}
      style={{ overflow: "visible" }}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fillColor ?? color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={fillColor ?? color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <motion.path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reducedMotion ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.6, ease: "easeOut" }}
      />
      <circle
        cx={lastPoint.x}
        cy={lastPoint.y}
        r="3"
        fill={color}
        stroke="#ffffff"
        strokeWidth="1.5"
      />
    </svg>
  );
}
export default Sparkline;
