import { RouterProvider } from "react-router-dom";
import { AppErrorBoundary } from "@/components/feedback/AppErrorBoundary";
import { AppProviders } from "./providers";
import { router } from "./router";

export default function App() {
  return (
    <AppErrorBoundary>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </AppErrorBoundary>
  );
}