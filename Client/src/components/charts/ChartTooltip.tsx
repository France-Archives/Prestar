import type { ReactNode } from "react";
import "./charts.css";

export interface ChartTooltipProps {
  x: number;
  y: number;
  visible: boolean;
  children: ReactNode;
}

export function ChartTooltip({ x, y, visible, children }: ChartTooltipProps) {
  if (!visible) return null;

  return (
    <div
      className="chart-tooltip"
      style={{
        left: `${Math.max(8, x)}px`,
        top: `${Math.max(8, y)}px`,
      }}
      role="tooltip"
      aria-hidden={!visible}
    >
      {children}
    </div>
  );
}
export default ChartTooltip;
