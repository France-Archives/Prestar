import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "@/app/App";
import "@/styles/index.css";

const RELOAD_FLAG = "prestar:module-reload-attempted";

// Clear the one-shot reload guard once the entry bundle boots cleanly.
try {
  sessionStorage.removeItem(RELOAD_FLAG);
} catch {
  // Ignore storage restrictions.
}

// Recover once if a lazy chunk fails to load (e.g., ERR_NETWORK_CHANGED or dev server restart).
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  try {
    if (!sessionStorage.getItem(RELOAD_FLAG)) {
      sessionStorage.setItem(RELOAD_FLAG, "1");
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);