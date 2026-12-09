import { BookOpen, Check, PackageCheck, Sparkles } from "lucide-react";
import { CheckboxField } from "@/components/forms/FormField";
import StatusBadge from "@/components/data-display/StatusBadge";
import BookCover from "@/features/books/components/BookCover";
import DeskCodeButton from "./DeskCodeButton";
import { BookStepTracker, DeadlineBar, type TrackerStep } from "./BookTracker";
import { useStudentBookCovers } from "./useStudentBookCovers";
import type { BorrowingRequest } from "@/types";
import { formatDate } from "@/utils/formatDate";

const CLOSED_NOTE: Record<string, string> = {
  RELEASE_REJECTED: "The library could not release this copy. You may request the book again.",
  CLAIMED: "Handed over and moved to Active loans.",
  EXPIRED: "Pickup deadline passed and the copy was released.",
  CANCELLED: "Request cancelled.",
};

interface Props {
  request: BorrowingRequest;
  onCancel?: (r: BorrowingRequest) => void;
  /** Set by the page when 2+ requests are ready: shows the "Pick up together" checkbox. */
  onPick?: (r: BorrowingRequest, picked: boolean) => void;
  picked?: boolean;
}

export default function RequestStatusCard({ request: r, onCancel, onPick, picked = false }: Props) {
  const { lookup } = useStudentBookCovers();
  const isOpen = r.status === "PENDING" || r.status === "APPROVED";
  const cancellable = r.status === "APPROVED";
  const extra = r as BorrowingRequest & { coverImageUrl?: string | null; author?: string | null; bookAuthor?: string | null };
  const resolved = lookup(r.bookId, r.bookTitle);
  const coverUrl = extra.coverImageUrl ?? resolved.coverImageUrl ?? null;
  const author = extra.author ?? extra.bookAuthor ?? resolved.author ?? undefined;
  const isAutoApproved = Boolean(r.decisionReason && /auto[- ]?approved/i.test(r.decisionReason));
  const extraNote = r.decisionReason && !isAutoApproved ? r.decisionReason : null;

  if (!isOpen) {
    return (
      <article className="card req-card req-card--closed">
        <div className="req-card__closed-row">
          <BookCover src={coverUrl} title={r.bookTitle} author={author} className="req-card__cover req-card__cover--sm" />
          <div className="req-card__closed-body">
            <div className="req-card__head">
              <div className="req-card__title-group">
                <h3 className="req-card__title">{r.bookTitle}</h3>
                {author && <span className="subtle req-card__author">{author}</span>}
              </div>
              <StatusBadge status={r.status} />
            </div>
            <p className="subtle req-card__meta">
              Requested {formatDate(r.requestedAt)} · {r.requestedDurationDays}-day loan
            </p>
            {(CLOSED_NOTE[r.status] || extraNote) && (
              <p className="subtle req-card__note">{extraNote ?? CLOSED_NOTE[r.status]}</p>
            )}
          </div>
        </div>
      </article>
    );
  }

  const steps: TrackerStep[] = [
    {
      key: "requested",
      label: "Requested",
      sublabel: formatDate(r.requestedAt),
      icon: Check,
      state: "done",
    },
    {
      key: "ready",
      label: "Ready for pickup",
      sublabel: r.approvedAt ? formatDate(r.approvedAt) : null,
      icon: PackageCheck,
      state: r.status === "APPROVED" ? "current" : "pending",
    },
    {
      key: "borrowed",
      label: "Borrowed",
      icon: BookOpen,
      state: "pending",
    },
  ];

  return (
    <article className="card req-card req-card--open req-card--wide">
      <div className="req-card__top req-card__wide-left">
        <BookCover src={coverUrl} title={r.bookTitle} author={author} className="req-card__cover" />
        <div className="req-card__main">
          <div className="req-card__head">
            <div className="req-card__title-group">
              <h3 className="req-card__title">{r.bookTitle}</h3>
              {author && <span className="subtle req-card__author">{author}</span>}
            </div>
            <div className="req-card__badges">
              <StatusBadge status={r.status} />
              {isAutoApproved && (
                <span className="req-card__auto-tag">
                  <Sparkles size={11} aria-hidden="true" />
                  Auto-approved
                </span>
              )}
            </div>
          </div>

          <p className="req-card__hint">
            {r.status === "APPROVED"
              ? "Show the code for this book at the desk. Not a loan yet."
              : "Waiting for approval from the library."}
          </p>

          <p className="subtle req-card__meta">
            Requested {formatDate(r.requestedAt)} · {r.requestedDurationDays}-day loan
            {(r.quantity ?? 1) > 1 ? ` · ${r.quantity} copies` : ""}
            {extraNote ? ` · ${extraNote}` : ""}
          </p>
        </div>
      </div>

      <div className="req-card__wide-mid">
        <BookStepTracker steps={steps} ariaLabel="Request progress" />
      </div>

      <div className="req-card__wide-right">
        {r.pickupDeadline && r.status === "APPROVED" && (
          <DeadlineBar
            startDate={r.approvedAt ?? r.requestedAt}
            deadlineDate={r.pickupDeadline}
            label="Pick up by"
          />
        )}

        {cancellable && (
          <div className="req-card__footer">
            {onPick && (
              <div className="req-card__pick">
                <CheckboxField
                  label="Pick up together"
                  aria-label={`Pick up together: ${r.bookTitle}`}
                  checked={picked}
                  onChange={(e) => onPick(r, e.target.checked)}
                />
              </div>
            )}
            <DeskCodeButton kind="requests" id={r.id} bookTitle={r.bookTitle} className="btn btn-primary btn-sm req-card__primary-btn" />
            {onCancel && (
              <button
                type="button"
                className="btn btn-sm req-card__cancel-btn"
                onClick={() => onCancel(r)}
              >
                Cancel request
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
