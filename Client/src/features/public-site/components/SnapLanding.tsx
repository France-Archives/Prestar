import { type ReactNode } from "react";
import { usePagedScroll, type PagedSection } from "../hooks/usePagedScroll";
import "../styles/landing.css";

interface SnapLandingProps {
  sections: PagedSection[];
  children: ReactNode;
}

export default function SnapLanding({ sections, children }: SnapLandingProps) {
  const { activeIdx, isPagerActive, scrollToIndex } = usePagedScroll(sections);

  return (
    <div
      className="snap-landing-root"
      data-pager={isPagerActive ? "active" : undefined}
      aria-label="Landing page"
    >
      {children}

      {/* Vertical dot navigation — real anchor links, desktop only */}
      <nav
        className="snap-dot-nav"
        aria-label="Page sections"
      >
        {sections.map((s, i) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            onClick={(e) => {
              e.preventDefault();
              scrollToIndex(i);
            }}
            className={`snap-dot${i === activeIdx ? " snap-dot--active" : ""}`}
            aria-label={`Jump to ${s.label}`}
            aria-current={i === activeIdx ? "true" : undefined}
            title={s.label}
          >
            <span className="snap-dot__tooltip" aria-hidden="true">{s.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
