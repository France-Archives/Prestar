import { Clock, type LucideIcon } from "lucide-react";
import { calendarDaysBetween, daysUntil, formatDate } from "@/utils/formatDate";

export type StepState = "done" | "current" | "pending" | "error";

export interface TrackerStep {
  key: string;
  label: string;
  sublabel?: string | null;
  icon: LucideIcon;
  state: StepState;
}

export function BookStepTracker({
  steps,
  ariaLabel = "Progress",
}: {
  steps: TrackerStep[];
  ariaLabel?: string;
}) {
  const errorIdx = steps.findIndex((s) => s.state === "error");

  return (
    <ol className="book-tracker" aria-label={ariaLabel}>
      {steps.map((step, index) => {
        const Icon = step.icon;
        const next = steps[index + 1];
        const lineState: "done" | "half" | "error" | "pending" = !next
          ? "pending"
          : errorIdx >= 0
            ? (index < errorIdx ? "error" : "pending")
            : step.state === "done" && (next.state === "done" || next.state === "current")
              ? "done"
              : step.state === "current" && next.state === "pending"
                ? "half"
                : "pending";

        return (
          <li
            key={step.key}
            className={`book-tracker__step is-${step.state}`}
            aria-current={step.state === "current" ? "step" : undefined}
          >
            <div className="book-tracker__node-row">
              <span className="book-tracker__circle" aria-hidden="true">
                <Icon size={13} strokeWidth={2.3} />
              </span>
              {index < steps.length - 1 && (
                <span className={`book-tracker__line is-${lineState}`} aria-hidden="true">
                  <span className="book-tracker__line-fill" />
                </span>
              )}
            </div>
            <div className="book-tracker__text">
              <span className="book-tracker__label">{step.label}</span>
              {step.sublabel && <span className="book-tracker__sub">{step.sublabel}</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export interface DeadlineBarProps {
  startDate: string;
  deadlineDate: string;
  label?: string;
}

export function DeadlineBar({ startDate, deadlineDate, label = "Deadline" }: DeadlineBarProps) {
  const left = daysUntil(deadlineDate);
  const totalDays = Math.max(1, calendarDaysBetween(startDate, deadlineDate));
  const elapsedDays = Math.max(0, totalDays - left);
  const pct = left < 0 ? 100 : Math.min(100, Math.max(6, Math.round((elapsedDays / totalDays) * 100)));

  const tone: "ok" | "warn" | "danger" = left < 0 ? "danger" : left <= 2 ? "warn" : "ok";
  const countdownText =
    left < 0
      ? `${-left} ${-left === 1 ? "day" : "days"} overdue`
      : left === 0
        ? "Due today"
        : `${left} ${left === 1 ? "day" : "days"} left`;

  return (
    <div className={`deadline-bar is-${tone}`}>
      <div className="deadline-bar__head">
        <span className="deadline-bar__label">
          <Clock size={12} aria-hidden="true" />
          <span>{label} · {formatDate(deadlineDate)}</span>
        </span>
        <strong className="deadline-bar__days">{countdownText}</strong>
      </div>
      <div
        className="deadline-bar__track"
        role="progressbar"
        aria-label={`${label}: ${countdownText}`}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span className="deadline-bar__fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export interface DeadlineCellProps {
  startDate?: string | null;
  deadlineDate?: string | null;
  open?: boolean;
  overdueDays?: number;
}

/** Compact inline deadline cell for staff tables: date + countdown + thin 3px time bar (closed rows: date only). */
export function DeadlineCell({
  startDate,
  deadlineDate,
  open = true,
  overdueDays,
}: DeadlineCellProps) {
  if (!deadlineDate) return null;
  if (!open) return <span className="deadline-cell__date">{formatDate(deadlineDate)}</span>;

  const left = typeof overdueDays === "number" && overdueDays > 0 ? -overdueDays : daysUntil(deadlineDate);
  const totalDays = startDate ? Math.max(1, calendarDaysBetween(startDate, deadlineDate)) : 7;
  const elapsedDays = Math.max(0, totalDays - left);
  const pct = left < 0 ? 100 : Math.min(100, Math.max(8, Math.round((elapsedDays / totalDays) * 100)));

  const tone: "ok" | "warn" | "danger" = left < 0 ? "danger" : left <= 2 ? "warn" : "ok";
  const text =
    left < 0
      ? `Overdue ${-left} ${-left === 1 ? "day" : "days"}`
      : left === 0
        ? "Due today"
        : `${left} ${left === 1 ? "day" : "days"} left`;

  return (
    <div className={`deadline-cell is-${tone}`}>
      <div className="deadline-cell__top">
        <span className="deadline-cell__date">{formatDate(deadlineDate)}</span>
        <span className="deadline-cell__days">{text}</span>
      </div>
      <span className="deadline-cell__track" aria-hidden="true">
        <span className="deadline-cell__fill" style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
