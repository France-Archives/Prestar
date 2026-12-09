import { BookOpen, Check, Hourglass, PackageCheck, X } from "lucide-react";
import StatusBadge from "@/components/data-display/StatusBadge";
import BookCover from "@/features/books/components/BookCover";
import DeskCodeButton from "./DeskCodeButton";
import { BookStepTracker, DeadlineBar, type TrackerStep } from "./BookTracker";
import { useStudentBookCovers } from "./useStudentBookCovers";
import type { Reservation } from "@/types";
import { formatDate } from "@/utils/formatDate";

interface Props {
  reservation: Reservation;
  onCancel?: (r: Reservation) => void;
  highlighted?: boolean;
}

export default function ReservationStatus({ reservation: r, onCancel, highlighted = false }: Props) {
  const { lookup } = useStudentBookCovers();
  const resolved = lookup(r.bookId, r.bookTitle);
  const coverUrl = resolved.coverImageUrl ?? null;
  const author = resolved.author ?? undefined;

  const isWaiting = r.status === "WAITING";
  const isOffered = r.status === "OFFERED";
  const isCollected = r.status === "COLLECTED";
  const isExpired = r.status === "EXPIRED";
  const isCancelled = r.status === "CANCELLED" || r.status === "SKIPPED";

  const steps: TrackerStep[] = [
    {
      key: "joined",
      label: "Joined",
      sublabel: formatDate(r.reservedAt),
      icon: Check,
      state: "done",
    },
    {
      key: "queue",
      label: "In queue",
      sublabel: isWaiting && r.queuePosition ? `Position #${r.queuePosition}` : null,
      icon: isCancelled ? X : isWaiting ? Hourglass : Check,
      state: isCancelled ? "error" : isWaiting ? "current" : "done",
    },
    {
      key: "offered",
      label: isExpired ? "Offer expired" : "Offered",
      sublabel: r.pickupDeadline ? formatDate(r.pickupDeadline) : null,
      icon: isExpired ? X : isCollected ? Check : PackageCheck,
      state: isExpired ? "error" : isOffered ? "current" : isCollected ? "done" : "pending",
    },
    {
      key: "borrowed",
      label: "Borrowed",
      icon: isCollected ? Check : BookOpen,
      state: isCollected ? "done" : "pending",
    },
  ];

  return (
    <article
      id={`reservation-${r.id}`}
      tabIndex={-1}
      className={`card req-card${highlighted || isOffered ? " req-card--highlight" : ""}`}
    >
      <div className="req-card__top">
        <BookCover src={coverUrl} title={r.bookTitle} author={author} className="req-card__cover" />
        <div className="req-card__main">
          <div className="req-card__head">
            <div className="req-card__title-group">
              <h3 className="req-card__title">{r.bookTitle}</h3>
              {author && <span className="subtle req-card__author">{author}</span>}
            </div>
            <StatusBadge status={r.status} />
          </div>

          <p className="req-card__hint">
            {isWaiting
              ? "We will notify you when a copy is ready for pickup."
              : isOffered
                ? "A copy is reserved for you. Show your library code at the desk."
                : isExpired
                  ? "The offer was not collected in time and passed to the next student."
                  : isCollected
                    ? "Collected and moved to Active loans."
                    : "Reservation closed."}
          </p>

          <p className="subtle req-card__meta">
            Reserved {formatDate(r.reservedAt)} ·{" "}
            {r.requestedDurationDays === null ? "Duration not set" : `${r.requestedDurationDays}-day loan`}
          </p>
        </div>
      </div>

      <BookStepTracker steps={steps} ariaLabel="Waiting list progress" />

      {isOffered && r.pickupDeadline && (
        <DeadlineBar
          startDate={r.reservedAt}
          deadlineDate={r.pickupDeadline}
          label="Collect by"
        />
      )}

      {(isOffered || (isWaiting && onCancel)) && (
        <div className="req-card__footer">
          {isOffered && (
            <DeskCodeButton purpose={`collect ${r.bookTitle}`} className="btn btn-primary btn-sm req-card__primary-btn" />
          )}
          {isWaiting && onCancel && (
            <button type="button" className="btn btn-sm req-card__cancel-btn" onClick={() => onCancel(r)}>
              Cancel reservation
            </button>
          )}
        </div>
      )}
    </article>
  );
}
