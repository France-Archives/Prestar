import { BarChart2 } from "lucide-react";
import "./charts.css";

export interface ChartEmptyProps {
  message?: string;
  icon?: typeof BarChart2;
}

export function ChartEmpty({
  message = "No data recorded for this period.",
  icon: Icon = BarChart2,
}: ChartEmptyProps) {
  return (
    <div className="chart-empty" role="status" aria-label={message}>
      <Icon size={28} className="chart-empty__icon" aria-hidden="true" />
      <p className="chart-empty__text">{message}</p>
    </div>
  );
}
export default ChartEmpty;
