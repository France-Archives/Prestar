import { useState, useEffect, useRef, useCallback } from "react";

export interface PagedSection {
  id: string;
  label: string;
}

function getHeaderHeight(): number {
  if (typeof document === "undefined") return 68;
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--header-h").trim();
  if (raw.endsWith("rem")) return parseFloat(raw) * 16;
  if (raw.endsWith("px")) return parseFloat(raw);
  return 68;
}

function checkPagerEnabled(): boolean {
  if (typeof window === "undefined") return false;
  // 1. Viewport width >= 768px (desktop/tablet landscape)
  if (window.innerWidth < 768) return false;
  // 2. Viewport height >= 480px
  if (window.innerHeight < 480) return false;
  // 3. No open modal or locked body scroll
  if (document.body.style.overflow === "hidden") return false;
  if (document.querySelector('[role="dialog"], #pub-mobile-menu')) return false;

  return true;
}

function getScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined") return "smooth";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

export function usePagedScroll(sections: PagedSection[]) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPagerActive, setIsPagerActive] = useState(checkPagerEnabled);

  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;

  const isLocked = useRef(false);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartY = useRef<number | null>(null);

  const unlock = useCallback(() => {
    isLocked.current = false;
    if (lockTimerRef.current) {
      clearTimeout(lockTimerRef.current);
      lockTimerRef.current = null;
    }
  }, []);

  const lock = useCallback(() => {
    isLocked.current = true;
    if (lockTimerRef.current) {
      clearTimeout(lockTimerRef.current);
    }

    const onScrollEnd = () => {
      window.removeEventListener("scrollend", onScrollEnd);
      unlock();
    };

    window.addEventListener("scrollend", onScrollEnd, { once: true });
    lockTimerRef.current = setTimeout(() => {
      window.removeEventListener("scrollend", onScrollEnd);
      unlock();
    }, 700);
  }, [unlock]);

  const getSectionElements = useCallback((): HTMLElement[] => {
    return sections
      .map((s) => document.getElementById(s.id))
      .filter(Boolean) as HTMLElement[];
  }, [sections]);

  const getCurrentIndex = useCallback(
    (elements?: HTMLElement[]): number => {
      const els = elements || getSectionElements();
      if (!els.length) return 0;
      const headerH = getHeaderHeight();
      const currentScroll = window.scrollY + headerH;
      let closestIdx = 0;
      let minDiff = Infinity;
      for (let i = 0; i < els.length; i++) {
        const top = els[i].getBoundingClientRect().top + window.scrollY;
        const diff = Math.abs(top - currentScroll);
        if (diff < minDiff) {
          minDiff = diff;
          closestIdx = i;
        }
      }
      return closestIdx;
    },
    [getSectionElements]
  );

  const scrollToIndex = useCallback(
    (targetIdx: number, customBehavior?: ScrollBehavior) => {
      const els = getSectionElements();
      if (!els.length) return;
      const clampedIdx = Math.max(0, Math.min(els.length - 1, targetIdx));
      const targetEl = els[clampedIdx];
      if (!targetEl) return;

      const behavior = customBehavior || getScrollBehavior();
      const headerH = getHeaderHeight();
      const targetTop = Math.max(0, Math.round(targetEl.getBoundingClientRect().top + window.scrollY - headerH));

      lock();
      setActiveIdx(clampedIdx);
      window.scrollTo({ top: targetTop, behavior });
    },
    [getSectionElements, lock]
  );

  // Resize & media query re-evaluation
  useEffect(() => {
    const handleResize = () => {
      setIsPagerActive(checkPagerEnabled());
    };

    window.addEventListener("resize", handleResize);

    const mqlWidth = window.matchMedia("(min-width: 768px)");
    const mqlHeight = window.matchMedia("(min-height: 480px)");
    mqlWidth.addEventListener("change", handleResize);
    mqlHeight.addEventListener("change", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      mqlWidth.removeEventListener("change", handleResize);
      mqlHeight.removeEventListener("change", handleResize);
    };
  }, []);

  // IntersectionObserver to keep activeIdx in sync during native scroll or dot clicks
  useEffect(() => {
    const els = getSectionElements();
    if (!els.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            const idx = els.indexOf(entry.target as HTMLElement);
            if (idx !== -1) setActiveIdx(idx);
          }
        }
      },
      { threshold: [0.5] }
    );

    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [getSectionElements]);

  // Main input listeners: wheel, keydown, touch
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (!checkPagerEnabled()) return;

      // Lock check: prevent trackpad momentum from paging
      if (isLocked.current) {
        e.preventDefault();
        return;
      }

      // Ignore small trackpad jitter (< 8px)
      if (Math.abs(e.deltaY) < 8) return;

      const els = getSectionElements();
      if (!els.length) return;
      const currIdx = getCurrentIndex(els);

      // Section taller than viewport: let wheel scroll naturally inside section until edge is reached
      const currentEl = els[currIdx];
      if (currentEl) {
        const rect = currentEl.getBoundingClientRect();
        const headerH = getHeaderHeight();
        if (e.deltaY > 0 && rect.bottom > window.innerHeight + 15) {
          return; // Let natural scroll advance inside the section
        }
        if (e.deltaY < 0 && rect.top < headerH - 15) {
          return; // Let natural scroll advance inside the section
        }
      }

      const direction = e.deltaY > 0 ? 1 : -1;
      const nextIdx = currIdx + direction;

      // Edge condition: at boundaries, do not wrap around
      if (nextIdx < 0 || nextIdx >= els.length) {
        return;
      }

      e.preventDefault();
      scrollToIndex(nextIdx);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!checkPagerEnabled()) return;

      // Do not hijack form controls or editable elements
      const target = e.target as HTMLElement | null;
      if (target) {
        const tagName = target.tagName.toLowerCase();
        if (
          tagName === "input" ||
          tagName === "textarea" ||
          tagName === "select" ||
          tagName === "button" ||
          tagName === "a" ||
          target.isContentEditable ||
          target.closest?.("[contenteditable='true']")
        ) {
          return;
        }
      }

      // Do not hijack when modifier keys are held
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const els = getSectionElements();
      if (!els.length) return;
      const currIdx = getCurrentIndex(els);

      let targetIdx: number | null = null;
      if (e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey)) {
        targetIdx = currIdx + 1;
      } else if (e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey)) {
        targetIdx = currIdx - 1;
      } else if (e.key === "Home") {
        targetIdx = 0;
      } else if (e.key === "End") {
        targetIdx = els.length - 1;
      }

      if (targetIdx === null) return;

      // Boundary check
      if (targetIdx < 0 || targetIdx >= els.length || targetIdx === currIdx) {
        if (targetIdx < 0 || targetIdx >= els.length) {
          e.preventDefault();
        }
        return;
      }

      e.preventDefault();
      if (isLocked.current) return;

      scrollToIndex(targetIdx);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!checkPagerEnabled()) return;
      if (e.touches.length === 1) {
        touchStartY.current = e.touches[0].clientY;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!checkPagerEnabled() || touchStartY.current === null) return;
      const touchEndY = e.changedTouches[0]?.clientY;
      if (typeof touchEndY !== "number") return;

      const deltaY = touchStartY.current - touchEndY;
      touchStartY.current = null;

      // Threshold: 40px
      if (Math.abs(deltaY) < 40) return;
      if (isLocked.current) return;

      const els = getSectionElements();
      if (!els.length) return;
      const currIdx = getCurrentIndex(els);

      const direction = deltaY > 0 ? 1 : -1;
      const nextIdx = currIdx + direction;

      if (nextIdx < 0 || nextIdx >= els.length) return;

      scrollToIndex(nextIdx);
    };

    // Attach listeners non-passively where needed for preventDefault
    window.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchend", handleTouchEnd);
      unlock();
    };
  }, [getSectionElements, getCurrentIndex, scrollToIndex, unlock]);

  return {
    activeIdx,
    isPagerActive,
    scrollToIndex,
  };
}
