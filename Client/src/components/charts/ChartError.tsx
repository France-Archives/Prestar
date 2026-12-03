import { AlertCircle } from "lucide-react";
import "./charts.css";

export interface ChartErrorProps {
  message?: string;
  onRetry?: () => void;
}

export function ChartError({
  message = "Failed to load chart data.",
  onRetry,
}: ChartErrorProps) {
  return (
    <div className="chart-error" role="alert">
      <AlertCircle size={24} color="var(--color-brick, #9e2a2b)" aria-hidden="true" />
      <p className="chart-error__message">{message}</p>
      {onRetry && (
        <button type="button" className="chart-error__retry" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
export default ChartError;
