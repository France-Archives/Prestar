import { AlertCircle } from "lucide-react";
import Button from "../ui/Button";

interface ErrorStateProps {
  title?: string;
  message: string;
  requestId?: string;
  onRetry?: () => void;
}

export default function ErrorState({ title = "Something went wrong", message, requestId, onRetry }: ErrorStateProps) {
  return (
    <div className="empty" role="alert">
      <span className="empty__icon empty__icon--error" aria-hidden="true">
        <AlertCircle />
      </span>
      <div className="empty__content">
        <h2>{title}</h2>
        <p className="subtle">{message}</p>
        {requestId && <p className="subtle">Reference: {requestId}</p>}
        {onRetry && (
          <Button variant="ghost" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}