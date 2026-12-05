import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import "../styles/landing.css";

/** Share of each wheel step that is scrolled (1 = browser speed). */
const WHEEL_SPEED = 0.6;
/** How much of the remaining distance each frame covers: lower glides longer. */
const EASE = 0.1;

/**
 * Slows mouse-wheel scrolling a little and eases it, so the page glides instead of jumping.
 * Touch, keyboard, the scrollbar and links keep the browser's own scrolling.
 */
function useGentleWheel() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let target = window.scrollY;
    let current = window.scrollY;
    let frame = 0;

    const step = () => {
      current += (target - current) * EASE;
      if (Math.abs(target - current) < 0.5) {
        current = target;
        frame = 0;
      } else {
        frame = requestAnimationFrame(step);
      }
      window.scrollTo({ top: current, behavior: "instant" });
    };

    const onWheel = (e: WheelEvent) => {
      // leave zoom, sideways scrolling and locked pages (open menu or dialog) to the browser
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (document.body.style.overflow === "hidden") return;
      e.preventDefault();
      if (!frame) current = target = window.scrollY;
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      target = Math.min(max, Math.max(0, target + px * WHEEL_SPEED));
      if (!frame) frame = requestAnimationFrame(step);
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(frame);
    };
  }, []);
}

/**
 * Section headings and their intro text rise into focus the first time they scroll into view.
 * Text is only hidden once this runs, so without JS (or with reduced motion) it is simply there.
 */
function useTextReveal(rootRef: RefObject<HTMLDivElement | null>) {
  // before paint, so text already on screen never flashes visible then hidden
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const els = root.querySelectorAll<HTMLElement>(".land-title, .land-subtitle, .cta-banner__headline, .cta-banner__lead");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-revealed");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    els.forEach((el) => {
      el.classList.add("text-reveal");
      io.observe(el);
    });
    return () => {
      io.disconnect();
      els.forEach((el) => el.classList.remove("text-reveal", "is-revealed"));
    };
  }, [rootRef]);
}

export default function SnapLanding({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useGentleWheel();
  useTextReveal(rootRef);

  return (
    <div ref={rootRef} className="snap-landing-root" aria-label="Landing page">
      {children}
    </div>
  );
}
