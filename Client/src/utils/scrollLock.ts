/**
 * Global reference-counted scroll lock manager.
 * Tracks lock count across all modals, drawers, and overlay dialogs so that
 * nested, stacked, or sequential overlays never restore "hidden" overflow
 * or prematurely unlock the page.
 */

let lockCount = 0;
let previousOverflow = "";
let previousPaddingRight = "";

export function acquireScrollLock(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  if (lockCount === 0) {
    previousOverflow = document.body.style.overflow;
    previousPaddingRight = document.body.style.paddingRight;

    // Compensate for scrollbar shift only if `scrollbar-gutter: stable` is not already reserving the gutter.
    const gutterStyle = window.getComputedStyle(document.documentElement).scrollbarGutter;
    const hasStableGutter = typeof gutterStyle === "string" && gutterStyle.includes("stable");
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (!hasStableGutter && scrollbarWidth > 0 && !previousPaddingRight) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    document.body.style.overflow = "hidden";
  }

  lockCount++;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseScrollLock();
  };
}

export function releaseScrollLock(): void {
  if (typeof document === "undefined") return;

  if (lockCount > 0) {
    lockCount--;
  }

  if (lockCount === 0) {
    // Restore original values (guard against restoring "hidden")
    document.body.style.overflow = previousOverflow === "hidden" ? "" : previousOverflow;
    document.body.style.paddingRight = previousPaddingRight;

    // Safety net: ensure body and documentElement have no leftover overflow hidden
    if (document.body.style.overflow === "hidden") {
      document.body.style.overflow = "";
    }
    if (document.documentElement.style.overflow === "hidden") {
      document.documentElement.style.overflow = "";
    }

    previousOverflow = "";
    previousPaddingRight = "";
  }
}

/**
 * Returns the current active lock counter.
 */
export function getScrollLockCount(): number {
  return lockCount;
}

/**
 * Reset scroll lock state completely (for testing or emergency safety net).
 */
export function resetScrollLock(): void {
  if (typeof document !== "undefined") {
    document.body.style.overflow = previousOverflow === "hidden" ? "" : previousOverflow;
    document.body.style.paddingRight = previousPaddingRight;
    if (document.body.style.overflow === "hidden") {
      document.body.style.overflow = "";
    }
    if (document.documentElement.style.overflow === "hidden") {
      document.documentElement.style.overflow = "";
    }
  }
  lockCount = 0;
  previousOverflow = "";
  previousPaddingRight = "";
}

/**
 * Safety net: ensures that if no modal or drawer overlay is actively in the DOM,
 * any dangling lock count or overflow styling on body/html is fully cleared.
 */
export function syncScrollLockSafetyNet(): void {
  if (typeof document === "undefined") return;

  const activeOverlays = document.querySelectorAll(
    ".dialog-overlay, [data-drawer='open']",
  );

  if (activeOverlays.length === 0) {
    resetScrollLock();
  }
}
