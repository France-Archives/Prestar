import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import EmptyState from "@/components/feedback/EmptyState";
import LoadingState from "@/components/feedback/LoadingState";
import { CheckboxField, SelectField } from "@/components/forms/FormField";
import QuantityStepper from "@/components/forms/QuantityStepper";
import PageHero from "@/components/layout/PageHero";
import { ROUTES } from "@/app/routeConfig";
import { useBorrowList, type BorrowListItem } from "@/context/BorrowListContext";
import BookCover from "@/features/books/components/BookCover";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as booksService from "@/services/booksService";
import * as borrowingService from "@/services/borrowingService";
import * as reportsService from "@/services/reportsService";
import * as reservationsService from "@/services/reservationsService";
import * as verificationService from "@/services/verificationService";
import type { CorSummary, UUID } from "@/types";
import { DURATION_OPTIONS } from "@/utils/constants";
import { describeError } from "@/utils/errors";

function corBlockingNotice(status: CorSummary["status"] | undefined): { message: string; label: string; to: string } | null {
  if (!status || status === "APPROVED") return null;
  if (status === "PENDING") {
    return {
      message: "Your COR is still under review. You can borrow once it is verified.",
      label: "View COR status",
      to: ROUTES.student.cor,
    };
  }
  if (status === "REJECTED") {
    return {
      message: "Your COR was rejected. Upload a new COR before you can borrow.",
      label: "Upload COR",
      to: ROUTES.student.uploadCor,
    };
  }
  if (status === "EXPIRED") {
    return {
      message: "Your COR has expired. Upload a current COR before you can borrow.",
      label: "Upload COR",
      to: ROUTES.student.uploadCor,
    };
  }
  if (status === "NOT_YET_EFFECTIVE") {
    return {
      message: "Your approved COR is for an upcoming term and is not in effect yet.",
      label: "View COR status",
      to: ROUTES.student.cor,
    };
  }
  return {
    message: "You need a verified COR for this term before you can borrow.",
    label: "Upload COR",
    to: ROUTES.student.uploadCor,
  };
}

export default function MyBorrowListPage() {
  const navigate = useNavigate();
  const { items, updateItem, setSelectedIds, removeItem, restoreItem } = useBorrowList();
  const toast = useToast();
  const reducedMotion = Boolean(useReducedMotion());
  const [reserve, setReserve] = useState<Record<UUID, boolean>>({});
  const [itemErrors, setItemErrors] = useState<Record<UUID, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ids = items.map((item) => item.book.id).join("|");

  // The stored list in sessionStorage can be stale (or a title gone), so always fetch current book details & availability from the server.
  const availability = useAsync(() => Promise.all(items.map((item) => booksService.getBook(item.book.id).catch(() => null))), [ids]);
  const cor = useAsync(() => verificationService.getMyCorSummary().catch(() => null), []);
  const dashboard = useAsync(() => reportsService.getStudentDashboard().catch(() => null), []);

  const freshBooks = new Map((availability.data ?? []).flatMap((book) => book ? [[book.id, book] as const] : []));
  const corNotice = corBlockingNotice(cor.data?.status ?? dashboard.data?.cor.status);

  const commitments = dashboard.data?.commitments;
  const maxActive = commitments && commitments.max > 0 ? commitments.max : null;
  const maxPerBook = commitments?.maxCopiesPerBook ?? null;
  const currentActive = commitments ? commitments.active : 0;
  const remainingSlots = maxActive !== null ? Math.max(0, maxActive - currentActive) : null;

  const heldForBook = (bookId: UUID): number => {
    const data = dashboard.data;
    if (!data) return 0;
    const reqs = data.pickupWaiting
      .filter((r) => r.bookId === bookId)
      .reduce((sum, r) => sum + (r.quantity ?? 1), 0);
    const loans = data.activeLoans.filter((l) => l.bookId === bookId).length;
    const res = data.reservations.filter((r) => r.bookId === bookId).length;
    return reqs + loans + res;
  };

  // Enforce the server's active-borrow cap on selection if more copies are currently selected than remaining slots.
  useEffect(() => {
    if (remainingSlots === null) return;
    const selected = items.filter((item) => item.selected);
    let running = 0;
    const keepIds: UUID[] = [];
    for (const item of selected) {
      if (running + item.quantity <= remainingSlots) {
        keepIds.push(item.book.id);
        running += item.quantity;
      }
    }
    if (keepIds.length < selected.length) {
      setSelectedIds(keepIds);
    }
  }, [remainingSlots, items, setSelectedIds]);

  const selectedItems = items.filter((item) => item.selected);
  const selectedCount = selectedItems.length;
  const selectedCopies = selectedItems.reduce((sum, item) => sum + item.quantity, 0);
  const maxSelectable = remainingSlots !== null ? Math.min(items.length, remainingSlots) : items.length;
  const allSelectableSelected = maxSelectable > 0 && selectedCount >= items.length;
  const atSelectionLimit = remainingSlots !== null && selectedCopies >= remainingSlots;

  const itemLimitInfo = (item: BorrowListItem) => {
    const fresh = freshBooks.get(item.book.id);
    const available = fresh?.availability.availableCopies ?? 0;
    const remBook = maxPerBook !== null ? Math.max(0, maxPerBook - heldForBook(item.book.id)) : available;
    const otherCopies = selectedItems
      .filter((entry) => entry.book.id !== item.book.id)
      .reduce((sum, entry) => sum + entry.quantity, 0);
    const remTotal = remainingSlots !== null ? Math.max(0, remainingSlots - otherCopies) : available;
    const maxAllowed = Math.min(remBook, remTotal, available);
    const exceedsLimit = available > 0 && item.quantity > maxAllowed;

    const perBookText = maxPerBook !== null
      ? `Limit reached: ${maxPerBook} ${maxPerBook === 1 ? "copy" : "copies"} per book.`
      : null;

    let limitWarning: string | null = null;
    if (available > 0 && remBook <= 0 && perBookText) {
      limitWarning = `${perBookText} Remove this title to submit.`;
    } else if (exceedsLimit) {
      if (maxAllowed === available) {
        limitWarning = available === 1
          ? "Only 1 copy is available now. Lower the quantity to continue."
          : `Only ${available} copies are available now. Lower the quantity to continue.`;
      } else if (perBookText && maxAllowed === remBook) {
        limitWarning = `${perBookText} Lower the quantity to ${maxAllowed}.`;
      } else {
        limitWarning = `Exceeds your remaining borrow limit (${remTotal} left). Lower the quantity or unselect another title.`;
      }
    }

    let hint: string | null = null;
    if (!limitWarning && available > 0 && item.quantity >= maxAllowed && maxAllowed > 0) {
      if (perBookText && maxAllowed === remBook) {
        hint = perBookText;
      } else if (maxAllowed === available) {
        hint = available === 1 ? "Only 1 copy available." : `Only ${available} copies available.`;
      } else {
        hint = `${remTotal} left in borrow limit.`;
      }
    }
    return { available, maxAllowed, exceedsLimit, limitWarning, hint };
  };

  const toggleSelectAll = () => {
    if (allSelectableSelected) {
      setSelectedIds([]);
      return;
    }
    if (remainingSlots === null) {
      setSelectedIds(items.map((item) => item.book.id));
      return;
    }
    let running = 0;
    const nextIds: UUID[] = [];
    for (const item of items) {
      if (running + item.quantity <= remainingSlots) {
        nextIds.push(item.book.id);
        running += item.quantity;
      }
    }
    setSelectedIds(nextIds);
  };

  const handleToggleItem = (item: BorrowListItem) => {
    if (item.selected) {
      updateItem(item.book.id, { selected: false });
      return;
    }
    if (remainingSlots !== null && selectedCopies + item.quantity > remainingSlots) return;
    updateItem(item.book.id, { selected: true });
  };

  const handleRemove = (item: BorrowListItem, index: number) => {
    const title = (freshBooks.get(item.book.id) ?? item.book).title;
    removeItem(item.book.id);
    setItemErrors((current) => {
      if (!(item.book.id in current)) return current;
      const next = { ...current };
      delete next[item.book.id];
      return next;
    });
    toast.info(`Removed ${title}`, {
      durationMs: 5000,
      action: {
        label: "Undo",
        onClick: () => restoreItem(item, index),
      },
    });
  };

  // A title with no copy left can only be reserved, and only if the student says so.
  const unavailable = (bookId: UUID) => freshBooks.get(bookId)?.availability.availableCopies === 0;

  const canSubmit = !corNotice
    && selectedItems.length > 0
    && !availability.loading
    && selectedItems.every((item) => {
      if (!freshBooks.has(item.book.id)) return false;
      if (unavailable(item.book.id)) return Boolean(reserve[item.book.id]);
      const info = itemLimitInfo(item);
      return !info.exceedsLimit && info.maxAllowed > 0;
    });

  const submitLabel = submitting
    ? "Submitting…"
    : selectedCount === 0
      ? "Submit requests"
      : selectedCopies === 1
        ? "Submit 1 copy"
        : `Submit ${selectedCopies} copies`;

  const submit = async () => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    try {
      const succeededIds: UUID[] = [];
      const failedErrors: Record<UUID, string> = {};

      for (const { book, requestedDurationDays, quantity } of selectedItems) {
        try {
          if (unavailable(book.id)) {
            await reservationsService.createReservation({ bookId: book.id, requestedDurationDays });
          } else {
            await borrowingService.createBorrowingRequest({ bookId: book.id, requestedDurationDays, quantity });
          }
          succeededIds.push(book.id);
        } catch (error) {
          failedErrors[book.id] = describeError(error);
        }
      }

      succeededIds.forEach((bookId) => removeItem(bookId));
      setItemErrors((current) => {
        const next = { ...current };
        for (const id of succeededIds) delete next[id];
        return { ...next, ...failedErrors };
      });

      const failedCount = Object.keys(failedErrors).length;
      if (succeededIds.length > 0 && failedCount === 0) {
        toast.success(
          succeededIds.length === 1
            ? "Borrow request submitted."
            : `${succeededIds.length} borrow requests submitted.`,
        );
        if (succeededIds.length === items.length) {
          navigate(`${ROUTES.student.borrowings}?tab=requests`);
          return;
        }
        void dashboard.reload();
        return;
      }

      if (succeededIds.length > 0) {
        toast.info(`${succeededIds.length} submitted; ${failedCount} could not be completed.`);
      }
      if (failedCount > 0) {
        void availability.reload();
        void dashboard.reload();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page">
      <PageHero title="My Borrow List" description="Review each title, quantity, and duration before submitting. Each title is processed independently." compact />

      {availability.loading && items.length > 0 ? (
        <LoadingState rows={3} />
      ) : items.length === 0 ? (
        <EmptyState title="Your borrow list is empty" text="Add available titles from the catalog, then review them here." action={<Link to={ROUTES.student.books} className="btn btn-primary">Browse books</Link>} />
      ) : (
        <div className="stack borrow-list-section">
          <div className="borrow-list-toolbar">
            <label className="check borrow-list-select-all">
              <input
                type="checkbox"
                checked={allSelectableSelected}
                disabled={maxSelectable === 0}
                onChange={toggleSelectAll}
              />
              <span>Select all</span>
            </label>
            <span className="borrow-list-count">
              {selectedCount} of {items.length} selected · {selectedCopies} {selectedCopies === 1 ? "copy" : "copies"}
            </span>
          </div>

          {remainingSlots === 0 && maxActive !== null && (
            <Alert kind="warn">
              You have reached the limit of {maxActive} active borrows or requests ({currentActive} active). Cancel a pending request or return a book before submitting more.
            </Alert>
          )}
          {remainingSlots !== null && remainingSlots > 0 && atSelectionLimit && selectedCount < items.length && maxActive !== null && (
            <Alert kind="info">
              Selection limit reached — you can have at most {maxActive} active borrows or requests ({currentActive} active, {remainingSlots} remaining).
            </Alert>
          )}

          <AnimatePresence initial={false}>
            {items.map((item, index) => {
              const fresh = freshBooks.get(item.book.id);
              const displayBook = fresh ?? item.book;
              const authors = displayBook.authors.map((author) => author.name).join(", ") || "Unknown author";
              const itemError = itemErrors[item.book.id];
              const limit = itemLimitInfo(item);
              const checkboxDisabled = !item.selected && remainingSlots !== null && selectedCopies + item.quantity > remainingSlots;
              return (
                <motion.article
                  key={item.book.id}
                  layout={!reducedMotion}
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: reducedMotion ? 0 : 0.2, ease: "easeOut" }}
                  className={`card card-pad stack borrow-list-card${item.selected ? "" : " is-unselected"}`}
                >
                  <div className="borrow-list-item">
                    <div className="borrow-list-item__select">
                      <input
                        type="checkbox"
                        checked={item.selected}
                        disabled={checkboxDisabled}
                        aria-label={`Select ${displayBook.title}`}
                        onChange={() => handleToggleItem(item)}
                      />
                    </div>
                    <Link
                      to={ROUTES.student.bookDetails(displayBook.id)}
                      className="borrow-list-item__cover"
                      aria-label={displayBook.title}
                    >
                      <BookCover src={displayBook.coverImageUrl} title={displayBook.title} author={authors} />
                    </Link>
                    <div className="borrow-list-item__info">
                      <h2 className="borrow-list-item__title">
                        <Link to={ROUTES.student.bookDetails(displayBook.id)}>{displayBook.title}</Link>
                      </h2>
                      <p className="subtle borrow-list-item__meta">
                        {authors}
                        {fresh && ` · ${fresh.availability.availableCopies} available now`}
                      </p>
                      {!unavailable(item.book.id) && (
                        <p className="subtle borrow-list-item__meta">
                          {item.quantity} {item.quantity === 1 ? "copy" : "copies"} · {item.requestedDurationDays} days
                        </p>
                      )}
                    </div>
                    {!unavailable(item.book.id) && (
                      <div className="borrow-list-item__qty">
                        <QuantityStepper
                          label="Quantity"
                          compact
                          value={item.quantity}
                          min={1}
                          max={Math.max(1, limit.maxAllowed)}
                          disabled={limit.maxAllowed <= 0}
                          hint={limit.hint}
                          onChange={(next) => updateItem(item.book.id, { quantity: next })}
                        />
                      </div>
                    )}
                    <div className="borrow-list-item__duration">
                      <SelectField
                        custom
                        label="Loan duration"
                        value={item.requestedDurationDays}
                        onChange={(event) => updateItem(item.book.id, { requestedDurationDays: Number(event.target.value) as typeof item.requestedDurationDays })}
                      >
                        {DURATION_OPTIONS.map((days) => <option key={days} value={days}>{days} days</option>)}
                      </SelectField>
                    </div>
                    <div className="borrow-list-item__remove">
                      <Button variant="ghost" size="sm" onClick={() => handleRemove(item, index)}>Remove</Button>
                    </div>
                  </div>
                  {itemError && <Alert kind="error">{itemError}</Alert>}
                  {limit.limitWarning && <Alert kind="warn">{limit.limitWarning}</Alert>}
                  {!fresh && <Alert kind="warn">Availability could not be checked for this title. Remove it, or reload the page to try again.</Alert>}
                  {unavailable(item.book.id) && (
                    <div className="stack">
                      <Alert kind="warn">No copy is available right now. You can join the reservation queue instead.</Alert>
                      <CheckboxField
                        label="Reserve this title instead of borrowing it"
                        checked={Boolean(reserve[item.book.id])}
                        onChange={(event) => setReserve((current) => ({ ...current, [item.book.id]: event.target.checked }))}
                      />
                    </div>
                  )}
                </motion.article>
              );
            })}
          </AnimatePresence>

          {corNotice && (
            <Alert kind="error">
              {corNotice.message}{" "}
              <Link to={corNotice.to}>{corNotice.label}</Link>
            </Alert>
          )}
          <div className="row-actions">
            <Button onClick={() => setConfirming(true)} loading={submitting} disabled={!canSubmit || submitting}>
              {submitLabel}
            </Button>
            <Link to={ROUTES.student.books} className="btn btn-ghost">Continue browsing</Link>
          </div>
          {confirming && (
            <ConfirmDialog
              title={selectedCount === 1 ? "Submit borrow request?" : "Submit borrow requests?"}
              message="The library will review each selected title."
              details={selectedItems.map((item) => {
                const title = (freshBooks.get(item.book.id) ?? item.book).title;
                return {
                  label: title,
                  value: unavailable(item.book.id)
                    ? "Reservation"
                    : `${item.quantity} ${item.quantity === 1 ? "copy" : "copies"} · ${item.requestedDurationDays} days`,
                };
              })}
              confirmLabel={submitLabel}
              onClose={() => setConfirming(false)}
              onConfirm={submit}
            />
          )}
        </div>
      )}
    </div>
  );
}
