import { Component, type ErrorInfo, type ReactNode } from "react";
import { isRouteErrorResponse, useRouteError } from "react-router-dom";

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

function ErrorFallbackView({ message }: { message: string }) {
  return (
    <div className="page" role="alert">
      <div className="empty">
        <h1>Unable to load this page</h1>
        <p className="subtle">{message}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.location.reload()}
        >
          Reload page
        </button>
      </div>
    </div>
  );
}

/** Catches uncaught render errors and failed lazy-route module loads so the app never renders a blank white page. */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Uncaught application error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      const msg = this.state.error.message || "A network or application error prevented this page from rendering.";
      return <ErrorFallbackView message={msg} />;
    }
    return this.props.children;
  }
}

export function RouteErrorFallback() {
  const error = useRouteError();
  let message = "A network or application error prevented this page from rendering.";
  if (isRouteErrorResponse(error)) {
    message = `${error.status} ${error.statusText || "Error"}`;
  } else if (error instanceof Error && error.message) {
    message = error.message;
  }
  return <ErrorFallbackView message={message} />;
}
