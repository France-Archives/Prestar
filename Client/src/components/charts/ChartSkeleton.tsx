import "./charts.css";

export interface ChartSkeletonProps {
  height?: number | string;
  className?: string;
}

export function ChartSkeleton({ height = 180, className = "" }: ChartSkeletonProps) {
  return (
    <div
      className={`chart-skeleton ${className}`}
      style={{ height: typeof height === "number" ? `${height}px` : height }}
      role="progressbar"
      aria-label="Loading chart data..."
    />
  );
}
export default ChartSkeleton;
