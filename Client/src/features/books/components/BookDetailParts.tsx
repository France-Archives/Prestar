import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Barcode,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  Info,
  Languages,
  Plus,
  Tag,
} from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { SelectField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import * as borrowingService from "@/services/borrowingService";
import * as reservationsService from "@/services/reservationsService";
import type { AllowedDurationDays, BookDetail } from "@/types";
import { DURATION_OPTIONS } from "@/utils/constants";
import { describeErrorView, type ErrorView } from "@/utils/errors";
import { can } from "@/utils/permissions";
import { useBorrowList } from "@/context/BorrowListContext";
import BookCover from "./BookCover";

export function BookCategoryChip({ name }: { name?: string | null }) {
  if (!name) return null;
  return (
    <span className="bk-modal__category">
      <BookOpen size={14} aria-hidden="true" />
      {name}
    </span>
  );
}

export function BookAvailabilityBlock({
  availability,
  isArchived = false,
}: {
  availability: BookDetail["availability"];
  isArchived?: boolean;
}) {
  const { availableCopies: available, totalUsableCopies: total } = availability;
  return (
    <div className={`bk-modal__availability${available > 0 ? " is-available" : " is-unavailable"}`}>
      <div className="bk-modal__availability-row">
        <span className="bk-modal__availability-status">
          {available > 0 && <span className="bk-modal__availability-dot" aria-hidden="true" />}
          {available > 0 ? "Available now" : "Unavailable · reserve"}
        </span>
        {total > 0 && <span className="bk-modal__availability-count">{available} of {total} copies</span>}
        {isArchived && <span className="badge badge-neutral">Archived</span>}
      </div>
      {total > 0 && (
        <div className="bk-modal__availability-bar" aria-hidden="true">
          {Array.from({ length: total }, (_, index) => (
            <span key={`copy-${index}`} className={index < available ? "is-filled" : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}

function iconForFact(label: string) {
  if (label === "ISBN") return <Barcode size={17} aria-hidden="true" />;
  if (label === "Publisher") return <Building2 size={17} aria-hidden="true" />;
  if (label === "Year") return <CalendarDays size={17} aria-hidden="true" />;
  if (label === "Language") return <Languages size={17} aria-hidden="true" />;
  return <Tag size={17} aria-hidden="true" />;
}

export function BookFactsGrid({ book }: { book: BookDetail }) {
  const rawFacts: [string, string | null | undefined][] = [
    ["ISBN", book.isbn],
    ["Publisher", book.publisher],
    ["Year", book.publicationYear ? String(book.publicationYear) : null],
    ["Language", book.language],
    ["Category", book.category?.name],
  ];

  const facts = rawFacts.filter(
    (entry): entry is [string, string] => Boolean(entry[1] && entry[1].trim() && entry[1].trim() !== "—"),
  );

  if (facts.length === 0) return null;

  return (
    <dl className="bk-detail__facts bk-modal__facts">
      {facts.map(([label, value]) => (
        <div className="bk-modal__fact" key={label}>
          <span className="bk-modal__fact-icon">{iconForFact(label)}</span>
          <span className="bk-modal__fact-copy">
            <dt>{label}</dt>
            <dd title={value}>{value}</dd>
          </span>
        </div>
      ))}
    </dl>
  );
}

interface ActionPanelProps {
  book: BookDetail;
  authors: string;
  reload: () => void;
  onNavigate?: () => void;
  showMoreInfo?: boolean;
}

export function BookActionPanel({
  book,
  authors,
  reload,
  onNavigate,
  showMoreInfo = false,
}: ActionPanelProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { addBook } = useBorrowList();
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [borrowDialogOpen, setBorrowDialogOpen] = useState(false);
  const [reservationConfirmOpen, setReservationConfirmOpen] = useState(false);
  const [duration, setDuration] = useState<AllowedDurationDays>(7);
  const [problem, setProblem] = useState<ErrorView | null>(null);

  const isStudent = user?.role === "STUDENT";
  const { availableCopies } = book.availability;
  const mode: "request" | "reserve" = availableCopies > 0 ? "request" : "reserve";

  const go = (to: string) => {
    onNavigate?.();
    navigate(to);
  };

  const addToBorrowList = () => {
    if (addBook(book)) {
      setAdded(true);
      toast.success(`${book.title} added to My Borrow List.`);
    } else {
      setAdded(true);
      toast.info(`${book.title} is already in My Borrow List.`);
    }
  };

  const act = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await reservationsService.createReservation({ bookId: book.id, requestedDurationDays: 7 });
      toast.success("You joined the reservation queue.");
      go(`${ROUTES.student.borrowings}?tab=waiting`);
    } catch (e) {
      setProblem(describeErrorView(e));
      reload();
      setBusy(false);
      throw e;
    }
  };

  const borrow = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const request = await borrowingService.createBorrowingRequest({
        bookId: book.id,
        requestedDurationDays: duration,
      });
      toast.success(request.message);
      setBorrowDialogOpen(false);
    } catch (e) {
      setProblem(describeErrorView(e));
      throw e;
    } finally {
      setBusy(false);
    }
  };

  if (!isStudent) {
    if (user && can(user, "CATALOG_MANAGE")) {
      return (
        <div>
          <Link to={ROUTES.staff.bookCopies(book.id)} className="btn btn-ghost" onClick={onNavigate}>
            Manage copies
          </Link>
        </div>
      );
    }
    return null;
  }

  return (
    <section className="bk-action" aria-label={mode === "reserve" ? "Reserve this book" : "Borrow this book"}>
      {mode === "reserve" && (
        <p className="subtle">No copies are available. Join the reservation queue to be notified when one is offered.</p>
      )}
      {problem && (
        <Alert kind="error">
          {problem.message}
          {problem.action && (
            <>
              {" "}
              <Link to={problem.action.to} onClick={onNavigate}>
                {problem.action.label}
              </Link>
            </>
          )}
        </Alert>
      )}
      <div className="bk-action__buttons">
        {mode === "request" && (
          <>
            <Button
              onClick={() => {
                setDuration(7);
                setBorrowDialogOpen(true);
              }}
              disabled={busy}
              className="bk-modal__action-button"
            >
              Borrow
            </Button>
            <Button
              onClick={addToBorrowList}
              disabled={busy}
              className={added ? "bk-modal__action-button is-added" : "bk-modal__action-button"}
            >
              {added ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              {added ? "Added to My Borrow List" : "Add to My Borrow List"}
            </Button>
          </>
        )}
        {mode === "reserve" && (
          <Button
            onClick={() => setReservationConfirmOpen(true)}
            disabled={busy}
            className="bk-modal__action-button"
          >
            Join the reservation queue
          </Button>
        )}
        {showMoreInfo && (
          <Link
            to={ROUTES.student.bookDetails(book.id)}
            className="btn btn-ghost bk-modal__more-link"
            onClick={onNavigate}
          >
            More info
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        )}
      </div>
      {added && (
        <div className="bk-modal__review-row">
          <Link to={ROUTES.student.borrowList} className="bk-modal__review-link" onClick={onNavigate}>
            Review My Borrow List →
          </Link>
        </div>
      )}
      {mode === "request" && (
        <p className="bk-modal__helper">
          <Info size={15} aria-hidden="true" />
          <span>Approved requests are held for pickup; loan starts at handover.</span>
        </p>
      )}
      {borrowDialogOpen && (
        <Modal
          title="Borrow this book?"
          size="md"
          closeBlocked={busy}
          onClose={() => setBorrowDialogOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setBorrowDialogOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void borrow()} loading={busy} disabled={busy}>
                {busy ? "Working…" : "Confirm Borrow"}
              </Button>
            </>
          }
        >
          <div className="borrow-confirm__layout">
            <div className="borrow-confirm__cover">
              <BookCover src={book.coverImageUrl} title={book.title} author={authors} />
            </div>
            <div className="borrow-confirm__details">
              <div className="borrow-confirm__meta">
                <h3 className="borrow-confirm__title" title={book.title}>{book.title}</h3>
                <p className="borrow-confirm__author">by <strong>{authors}</strong></p>
              </div>
              <SelectField
                custom
                label="Loan duration"
                value={duration}
                onChange={(event) => setDuration(Number(event.target.value) as AllowedDurationDays)}
              >
                {DURATION_OPTIONS.map((days) => (
                  <option key={days} value={days}>
                    {days} days
                  </option>
                ))}
              </SelectField>
              <p className="borrow-confirm__note">
                Pickup details are given after approval. Your loan period starts at handover.
              </p>
            </div>
          </div>
          {problem && (
            <Alert kind="error">
              {problem.message}
            </Alert>
          )}
        </Modal>
      )}
      {reservationConfirmOpen && (
        <ConfirmDialog
          title="Join the reservation queue?"
          message={`You will join the reservation queue for ${book.title} and be notified when a copy is offered.`}
          details={[{ label: "Book", value: book.title }]}
          confirmLabel="Join queue"
          loading={busy}
          onClose={() => setReservationConfirmOpen(false)}
          onConfirm={act}
        />
      )}
    </section>
  );
}
