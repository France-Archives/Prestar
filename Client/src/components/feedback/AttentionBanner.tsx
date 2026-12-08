import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, Info } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import "./AttentionBanner.css";

export type AttentionLevel = "urgent" | "warning" | "success" | "info";

export interface AttentionBannerProps {
  level: AttentionLevel;
  title: string;
  children?: ReactNode;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
  compact?: boolean;
  className?: string;
}

const LEVEL_META: Record<AttentionLevel, { label: string; icon: typeof Info }> = {
  urgent: { label: "Action required", icon: AlertOctagon },
  warning: { label: "Needs attention", icon: AlertTriangle },
  success: { label: "All clear", icon: CheckCircle2 },
  info: { label: "Note", icon: Info },
};

export default function AttentionBanner({
  level,
  title,
  children,
  actionLabel,
  actionTo,
  onAction,
  compact = false,
  className = "",
}: AttentionBannerProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const { label, icon: Icon } = LEVEL_META[level];
  const isUrgent = level === "urgent";

  return (
    <motion.div
      role={isUrgent ? "alert" : "status"}
      className={`attention-banner attention-banner--${level}${compact ? " attention-banner--compact" : ""} ${className}`.trim()}
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
    >
      <span className="attention-banner__icon" aria-hidden="true">
        <Icon size={compact ? 18 : 20} strokeWidth={2} />
      </span>

      <div className="attention-banner__body">
        <div className="attention-banner__head">
          <span className="attention-banner__tag">{label}</span>
          <strong className="attention-banner__title">{title}</strong>
        </div>
        {children && <div className="attention-banner__text">{children}</div>}
      </div>

      {actionLabel && actionTo && (
        <Link to={actionTo} className="attention-banner__action">
          <span>{actionLabel}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      )}

      {actionLabel && !actionTo && onAction && (
        <button type="button" className="attention-banner__action" onClick={onAction}>
          <span>{actionLabel}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      )}
    </motion.div>
  );
}
