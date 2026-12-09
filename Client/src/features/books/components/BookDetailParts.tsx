import { useMemo, useState } from "react";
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
  Pencil,
  Plus,
  Tag,
} from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { SelectField } from "@/components/forms/FormField";
import QuantityStepper from "@/components/forms/QuantityStepper";
import Modal from "@/components/ui/Modal";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import * as borrowingService from "@/services/borrowingService";
import * as reportsService from "@/services/reportsService";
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

interface BookActionModalProps {
  title: string;
  book: BookDetail;
  authors: string;
  duration: AllowedDurationDays;
  durationHint?: string | null;
  onDurationChange: (days: AllowedDurationDays) => void;
  quantityLabel?: string;
  quantity: number;
  maxQuantity: number;
  quantityDisabled?: boolean;
  quantityHint?: string | null;
  quantityHintTone?: "muted" | "warn";
  onQuantityChange: (next: number) => void;
  totalInList?: number | null;
  note: string;
  primaryLabel: string;
  primaryDisabled?: boolean;
  loading?: boolean;
  problem?: ErrorView | null;
  onClose: () => void;
  onPrimary: () => void;
}

function BookActionModal({
  title,
  book,
  authors,
  duration,
  durationHint = null,
  onDurationChange,
  quantityLabel = "Quantity",
  quantity,
  maxQuantity,
  quantityDisabled = false,
  quantityHint = null,
  quantityHintTone = "muted",
  onQuantityChange,
  totalInList = null,
  note,
  primaryLabel,
  primaryDisabled = false,
  loading = false,
  problem = null,
  onClose,
  onPrimary,
}: BookActionModalProps) {
  return (
    <Modal
      title={title}
      size="md"
      closeBlocked={loading}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={onPrimary} loading={loading} disabled={loading || primaryDisabled}>
            {loading ? "Working…" : primaryLabel}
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
            hint={durationHint ?? undefined}
            value={duration}
            disabled={loading}
            onChange={(event) => onDurationChange(Number(event.target.value) as AllowedDurationDays)}
          >
            {DURATION_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {days} days
              </option>
            ))}
          </SelectField>
          <QuantityStepper
            label={quantityLabel}
            value={quantity}
            min={1}
            max={Math.max(1, maxQuantity)}
            disabled={loading || quantityDisabled}
            hint={totalInList !== null ? `Total in list: ${totalInList}` : null}
            onChange={onQuantityChange}
          />
          {quantityHint && (
            <p
              className={quantityHintTone === "warn" ? "qty-stepper__limit-warn" : "qty-stepper__hint"}
              role="status"
            >
              {quantityHint}
            </p>
          )}
          <p className="borrow-confirm__note">{note}</p>
        </div>
      </div>
      {problem && (
        <Alert kind="error">
          {problem.message}
        </Alert>
      )}
    </Modal>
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
  const { items, upsertBook, updateItem, removeItem } = useBorrowList();
  const [busy, setBusy] = useState(false);
  const [borrowDialogOpen, setBorrowDialogOpen] = useState(false);
  const [listDialogMode, setListDialogMode] = useState<"add" | "edit" | null>(null);
  const [reservationConfirmOpen, setReservationConfirmOpen] = useState(false);
  const [duration, setDuration] = useState<AllowedDurationDays>(7);
  const [listDuration, setListDuration] = useState<AllowedDurationDays>(7);
  const [borrowQty, setBorrowQty] = useState(1);
  const [listQty, setListQty] = useState(1);
  const [problem, setProblem] = useState<ErrorView | null>(null);

  const isStudent = user?.role === "STUDENT";
  const dashboard = useAsync(
    () => (isStudent ? reportsService.getStudentDashboard().catch(() => null) : Promise.resolve(null)),
    [isStudent, book.id],
  );

  const { availableCopies } = book.availability;
  const mode: "request" | "reserve" = availableCopies > 0 ? "request" : "reserve";
  const existingListItem = items.find((item) => item.book.id === book.id) ?? null;
  const inListQty = existingListItem?.quantity ?? 0;

  const { maxPerBook, remainingForBook, remainingTotal, maxQty, alreadyAtBookMax } = useMemo(() => {
    const data = dashboard.data;
    const perBook = data?.commitments.maxCopiesPerBook ?? null;
    const heldRequests = (data?.pickupWaiting ?? [])
      .filter((r) => r.bookId === book.id)
      .reduce((sum, r) => sum + (r.quantity ?? 1), 0);
    const heldLoans = (data?.activeLoans ?? []).filter((l) => l.bookId === book.id).length;
    const heldReservations = (data?.reservations ?? []).filter((r) => r.bookId === book.id).length;
    const heldForBook = heldRequests + heldLoans + heldReservations;

    const remBook = perBook !== null ? Math.max(0, perBook - heldForBook) : availableCopies;
    const remTotal = data && data.commitments.max > 0
      ? Math.max(0, data.commitments.max - data.commitments.active)
      : availableCopies;
    const cap = Math.min(remBook, remTotal, availableCopies);
    return {
      maxPerBook: perBook,
      remainingForBook: remBook,
      remainingTotal: remTotal,
      maxQty: cap,
      alreadyAtBookMax: perBook !== null && remBook <= 0,
    };
  }, [dashboard.data, book.id, availableCopies]);

  const maxAddQty = Math.max(0, Math.min(remainingForBook - inListQty, remainingTotal, availableCopies));
  const limitPerBookText = maxPerBook !== null
    ? `Limit reached: ${maxPerBook} ${maxPerBook === 1 ? "copy" : "copies"} per book.`
    : null;

  const capReason = (forTotal = false): string | null => {
    const bookCap = forTotal ? remainingForBook : Math.max(0, remainingForBook - inListQty);
    const activeCap = forTotal ? maxQty : maxAddQty;
    if (limitPerBookText && (alreadyAtBookMax || activeCap === bookCap)) {
      return limitPerBookText;
    }
    if (activeCap === availableCopies) {
      return availableCopies === 1 ? "Only 1 copy available." : `Only ${availableCopies} copies available.`;
    }
    if (remainingTotal <= 0) return "Borrow limit reached.";
    return `${remainingTotal} remaining in your borrow limit.`;
  };

  const quantityHint = (currentQty: number, limit: number, forTotal = false): string | null => {
    if (alreadyAtBookMax && limitPerBookText) return limitPerBookText;
    if (limit <= 0 || currentQty >= limit) return capReason(forTotal);
    return null;
  };

  const go = (to: string) => {
    onNavigate?.();
    navigate(to);
  };

  const openAddDialog = () => {
    setListDuration(existingListItem ? existingListItem.requestedDurationDays : 7);
    setListQty(1);
    setListDialogMode("add");
  };

  const openEditDialog = () => {
    if (!existingListItem) return;
    setListDuration(existingListItem.requestedDurationDays);
    setListQty(Math.max(1, Math.min(Math.max(1, maxQty), existingListItem.quantity)));
    setListDialogMode("edit");
  };

  const saveToBorrowList = () => {
    const isEdit = listDialogMode === "edit";
    const finalQty = isEdit ? listQty : inListQty + listQty;
    upsertBook(book, finalQty, listDuration);
    setListDialogMode(null);
    const summary = `${finalQty} ${finalQty === 1 ? "copy" : "copies"} · ${listDuration} days`;
    if (isEdit) {
      toast.success(`Updated ${book.title} (${summary}) in My Borrow List.`);
    } else if (inListQty > 0) {
      toast.success(`Added ${listQty} more to ${book.title} (${summary} in list).`);
    } else {
      toast.success(`${book.title} (${summary}) added to My Borrow List.`);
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
        quantity: borrowQty,
      });
      if (existingListItem) {
        const remainingAfterBorrow = Math.max(0, maxQty - borrowQty);
        const nextListQty = Math.min(existingListItem.quantity - borrowQty, remainingAfterBorrow);
        if (nextListQty <= 0) {
          removeItem(book.id);
        } else {
          updateItem(book.id, { quantity: nextListQty });
        }
      }
      toast.success(request.message);
      setBorrowDialogOpen(false);
      reload();
      void dashboard.reload();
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
                setBorrowQty(1);
                setProblem(null);
                setBorrowDialogOpen(true);
              }}
              disabled={busy || maxQty <= 0}
              className="bk-modal__action-button"
            >
              Borrow
            </Button>
            <div className="bk-action__add-group">
              <Button
                variant="secondary"
                onClick={openAddDialog}
                disabled={busy || alreadyAtBookMax}
                className="bk-modal__action-button"
              >
                <Plus size={16} aria-hidden="true" />
                Add to My Borrow List
              </Button>
              {maxAddQty <= 0 && capReason(false) && (
                <span className="qty-stepper__limit-warn" role="status">
                  {capReason(false)}
                </span>
              )}
            </div>
            {existingListItem && (
              <div className="bk-modal__in-list">
                <span className="bk-modal__in-list-label">
                  <Check size={15} aria-hidden="true" />
                  In your list: {existingListItem.quantity}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={openEditDialog}
                  disabled={busy}
                  className="bk-modal__in-list-edit"
                >
                  <Pencil size={14} aria-hidden="true" />
                  Edit
                </Button>
              </div>
            )}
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
      {existingListItem && (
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
        <BookActionModal
          title="Borrow this book?"
          book={book}
          authors={authors}
          duration={duration}
          onDurationChange={setDuration}
          quantityLabel="Quantity"
          quantity={borrowQty}
          maxQuantity={maxQty}
          quantityDisabled={maxQty <= 0}
          quantityHint={quantityHint(borrowQty, maxQty, true)}
          quantityHintTone="warn"
          onQuantityChange={setBorrowQty}
          note="Pickup details are given after approval. Your loan period starts at handover."
          primaryLabel="Confirm Borrow"
          primaryDisabled={maxQty <= 0}
          loading={busy}
          problem={problem}
          onClose={() => setBorrowDialogOpen(false)}
          onPrimary={() => void borrow()}
        />
      )}
      {listDialogMode && (
        <BookActionModal
          title="Add to My Borrow List"
          book={book}
          authors={authors}
          duration={listDuration}
          durationHint={listDialogMode === "add" && existingListItem ? "Applies to all copies of this book in your list." : null}
          onDurationChange={setListDuration}
          quantityLabel={listDialogMode === "add" ? "Copies to add" : "Quantity"}
          quantity={listQty}
          maxQuantity={listDialogMode === "add" ? maxAddQty : maxQty}
          quantityDisabled={listDialogMode === "add" ? maxAddQty <= 0 : maxQty <= 0}
          quantityHint={quantityHint(
            listQty,
            listDialogMode === "add" ? maxAddQty : maxQty,
            listDialogMode === "edit",
          )}
          quantityHintTone="warn"
          onQuantityChange={setListQty}
          totalInList={listDialogMode === "add" && maxAddQty > 0 ? inListQty + listQty : listDialogMode === "add" ? inListQty : null}
          note="Nothing is reserved until you borrow from your list."
          primaryLabel={listDialogMode === "edit" ? "Update list" : "Add to list"}
          primaryDisabled={listDialogMode === "edit" ? maxQty <= 0 : maxAddQty <= 0}
          onClose={() => setListDialogMode(null)}
          onPrimary={saveToBorrowList}
        />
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
