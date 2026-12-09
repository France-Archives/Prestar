import { useState } from "react";
import { AlertTriangle, BookOpen, Check, Clock, Undo2 } from "lucide-react";
import DeskCodeButton from "./DeskCodeButton";
import PickedCodeBar from "./PickedCodeBar";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import EmptyState from "@/components/feedback/EmptyState";
import { CheckboxField, SelectField } from "@/components/forms/FormField";
import StatusBadge from "@/components/data-display/StatusBadge";
import BookCover from "@/features/books/components/BookCover";
import { useToast } from "@/hooks/useToast";
import * as renewalsService from "@/services/renewalsService";
import type { AllowedDurationDays, Loan } from "@/types";
import { daysUntil, formatDate } from "@/utils/formatDate";
import { BookStepTracker, DeadlineBar, type TrackerStep } from "./BookTracker";
import { useStudentBookCovers } from "./useStudentBookCovers";

const DURATIONS: AllowedDurationDays[] = [3, 7, 14, 21, 30, 60];

interface Props {
  loans: Loan[];
  onChanged?: () => void;
  /** Hide renew buttons (dashboard summary). */
  compact?: boolean;
}

// The backend decides if a renewal is allowed (eligibility, nobody waiting, renewal limit). Its answer is shown as-is.
export default function MyActiveLoans({ loans, onChanged, compact = false }: Props) {
  const toast = useToast();
  const { lookup } = useStudentBookCovers();
  const [target, setTarget] = useState<Loan | null>(null);
  const [duration, setDuration] = useState<AllowedDurationDays>(7);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  if (loans.length === 0) return <EmptyState title="No active loans" text="Browse the catalog to request a book." />;

  // Ticks of loans that were returned drop out when the list reloads.
  const canPick = !compact && loans.length >= 2;
  const picked = canPick ? loans.filter((l) => ticked.has(l.id)) : [];
  const togglePick = (id: string, on: boolean) =>
    setTicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });

  const renew = async () => {
    if (!target) return;
    const res = await renewalsService.createRenewal(target.id, { requestedDurationDays: duration });
    if (res.status === "APPROVED") toast.success(`Renewed. New due date: ${res.newDueAt ? formatDate(res.newDueAt) : "updated"}.`);
    else toast.info(`Renewal not approved: ${res.decisionReason ?? "see the library."}`);
    onChanged?.();
  };

  return (
    <>
      <div className={compact ? "stack" : `req-cards-grid${loans.length === 1 ? " is-single" : ""}`}>
        {loans.map((l) => {
          const left = daysUntil(l.dueAt);
          const overdue = left < 0;
          const resolved = lookup(l.bookId, l.bookTitle);
          const coverUrl = l.coverImageUrl ?? resolved.coverImageUrl ?? null;
          const author = resolved.author ?? undefined;

          const steps: TrackerStep[] = [
            {
              key: "borrowed",
              label: "Borrowed",
              sublabel: formatDate(l.borrowedAt),
              icon: Check,
              state: "done",
            },
            {
              key: "due",
              label: overdue ? "Overdue" : "Due",
              sublabel: formatDate(l.dueAt),
              icon: overdue ? AlertTriangle : Clock,
              state: overdue ? "error" : "current",
            },
            {
              key: "returned",
              label: "Returned",
              icon: Undo2,
              state: "pending",
            },
          ];

          return (
            <article key={l.id} className="card req-card">
              <div className="req-card__top">
                <BookCover
                  src={coverUrl}
                  title={l.bookTitle}
                  author={author}
                  className={`req-card__cover${compact ? " req-card__cover--sm" : ""}`}
                />
                <div className="req-card__main">
                  <div className="req-card__head">
                    <div className="req-card__title-group">
                      <h3 className="req-card__title">{l.bookTitle}</h3>
                      {author && <span className="subtle req-card__author">{author}</span>}
                    </div>
                    <StatusBadge status={overdue ? "OVERDUE" : l.status} />
                  </div>
                  <p className="subtle req-card__meta">
                    Copy {l.copyBarcode} · Borrowed {formatDate(l.borrowedAt)} · Renewed {l.renewedCount}×
                  </p>
                </div>
              </div>

              {!compact && <BookStepTracker steps={steps} ariaLabel="Loan progress" />}

              <DeadlineBar startDate={l.borrowedAt} deadlineDate={l.dueAt} label="Due" />

              {!compact && (
                <div className="req-card__footer">
                  {canPick && (
                    <div className="req-card__pick">
                      <CheckboxField
                        label="Return together"
                        aria-label={`Return together: ${l.bookTitle}`}
                        checked={ticked.has(l.id)}
                        onChange={(e) => togglePick(l.id, e.target.checked)}
                      />
                    </div>
                  )}
                  <DeskCodeButton kind="loans" id={l.id} bookTitle={l.bookTitle} className="btn btn-primary btn-sm req-card__primary-btn" />
                  <Button variant="secondary" size="sm" onClick={() => { setTarget(l); setDuration(7); }}>
                    <BookOpen size={14} aria-hidden="true" />
                    Renew
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <PickedCodeBar kind="loans" books={picked.map((l) => ({ id: l.id, title: l.bookTitle }))} onClear={() => setTicked(new Set())} />

      {target && (
        <ConfirmDialog
          title={`Renew ${target.bookTitle}?`}
          message={`A renewal request for ${duration} days will be submitted.`}
          details={[{ label: "Book", value: target.bookTitle }, { label: "Requested extension", value: `${duration} days` }]}
          confirmLabel="Request renewal"
          onConfirm={renew}
          onClose={() => setTarget(null)}
        >
          <SelectField custom label="Renewal duration" value={duration} onChange={(e) => setDuration(Number(e.target.value) as AllowedDurationDays)}>
            {DURATIONS.map((d) => (
              <option key={d} value={d}>{d} days</option>
            ))}
          </SelectField>
          <p className="subtle">The new due date is counted from the approval date. Renewals are decided automatically and are rejected when another student is waiting for this title.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
