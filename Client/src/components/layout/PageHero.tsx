import type { ReactNode } from "react";
import BackButton from "@/components/navigation/BackButton";
import "./PageHero.css";

interface PageHeroProps {
  eyebrow?: string;
  title: string;
  description?: string;
  subtitle?: string;
  meta?: ReactNode;
  leading?: ReactNode;
  backTo?: string;
  actions?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
  isDashboard?: boolean;
}

export default function PageHero({
  eyebrow = "Student",
  title,
  description,
  subtitle,
  meta,
  leading,
  backTo,
  actions,
  children,
  compact = false,
  isDashboard = false,
}: PageHeroProps) {
  const desc = description ?? subtitle;
  const descriptionParts = desc?.split(/(\*\*[^*]+\*\*)/g);
  const back = leading ?? (backTo ? <BackButton fallback={backTo} /> : null);

  const heroVariantClass = isDashboard ? "page-hero--dashboard" : "page-hero--compact";

  return (
    <header className={`page-hero ${heroVariantClass}`}>
      <div className="page-hero__copy">
        <div className="page-hero__meta">
          {back}
          <span className="page-hero__eyebrow">{eyebrow}</span>
        </div>
        <h1 className="page-hero__title">{title}</h1>
        {descriptionParts && (
          <p className="page-hero__description">
            {descriptionParts.map((part, index) =>
              part.startsWith("**") && part.endsWith("**")
                ? <strong key={index}>{part.slice(2, -2)}</strong>
                : part
            )}
          </p>
        )}
        {(meta || actions) && (
          <div className="page-hero__actions">
            {meta && <span className="page-hero__chip">{meta}</span>}
            {actions}
          </div>
        )}
        {children && <div className="page-hero__children">{children}</div>}
      </div>
    </header>
  );
}
