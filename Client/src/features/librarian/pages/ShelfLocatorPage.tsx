import { Link } from "react-router-dom";
import { ROUTES } from "@/app/routeConfig";
import { useEffect, useRef, useState } from "react";
import { BookOpen, CheckCircle2, ChevronDown, MapPinned, PackageCheck, X } from "lucide-react";
import Button from "@/components/common/Button";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import Alert from "@/components/feedback/Alert";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import { SelectField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import PageHero from "@/components/layout/PageHero";
import BookCover from "@/features/books/components/BookCover";
import { useAsync } from "@/hooks/useAsync";
import * as booksService from "@/services/booksService";
import { useAuth } from "@/hooks/useAuth";
import { can } from "@/utils/permissions";
import type { ShelfCopy } from "@/services/booksService";

export function ShelfLocatorPanel() {
  return <ShelfLocatorPage hideHero />;
}

export default function ShelfLocatorPage({ hideHero = false }: { hideHero?: boolean } = {}) {
  const { user } = useAuth();
  const canMove = can(user, "SHELF_MANAGE");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [shelfLocation, setShelfLocation] = useState("");
  const [status, setStatus] = useState("");
  const [condition, setCondition] = useState("");
  const [shelfMenuOpen, setShelfMenuOpen] = useState(false);
  const [shelfSearch, setShelfSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<ShelfCopy | null>(null);
  const [newShelf, setNewShelf] = useState("");
  const [busy, setBusy] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const submitting = useRef(false);
  const shelfDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!shelfMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && shelfDropdownRef.current?.contains(e.target)) return;
      setShelfMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShelfMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [shelfMenuOpen]);

  const copies = useAsync(() => booksService.listShelfLocator({
    search: debouncedSearch || undefined,
    shelfLocation: shelfLocation || undefined,
    status: status || undefined,
    conditionStatus: condition || undefined,
    page,
    limit: 20,
  }), [debouncedSearch, shelfLocation, status, condition, page]);
  const overview = useAsync(() => booksService.listShelfOverview(), []);
  const rows = copies.data?.data ?? [];
  const pagination = copies.data?.pagination;
  const totalPages = Math.max(1, pagination?.totalPages ?? 1);

  const totalCopies = overview.data
    ? overview.data.shelves.reduce((sum, shelf) => sum + shelf.totalCopies, 0) + overview.data.unassigned.totalCopies
    : 0;
  const totalAvailable = overview.data
    ? overview.data.shelves.reduce((sum, shelf) => sum + shelf.availableCopies, 0) + overview.data.unassigned.availableCopies
    : 0;
  const unassignedCount = overview.data?.unassigned.totalCopies ?? 0;

  const activeFilters = [
    ...(search.trim() ? [{ key: "search", label: `Search: ${search.trim()}`, clear: () => { setSearch(""); setDebouncedSearch(""); setPage(1); } }] : []),
    ...(shelfLocation ? [{ key: "shelf", label: `Shelf: ${shelfLocation === "unassigned" ? "Unassigned" : shelfLocation}`, clear: () => { setShelfLocation(""); setPage(1); } }] : []),
    ...(status ? [{ key: "status", label: `Status: ${status}`, clear: () => { setStatus(""); setPage(1); } }] : []),
    ...(condition ? [{ key: "condition", label: `Condition: ${condition}`, clear: () => { setCondition(""); setPage(1); } }] : []),
  ];

  const filteredShelves = (overview.data?.shelves ?? []).filter((shelf) =>
    shelf.name.toLocaleLowerCase().includes(shelfSearch.trim().toLocaleLowerCase()),
  );

  const currentShelfLabel = shelfLocation === ""
    ? `All shelves (${totalCopies})`
    : shelfLocation === "unassigned"
      ? `Unassigned (${unassignedCount})`
      : shelfLocation;

  const selectShelf = (value: string) => {
    setShelfLocation(value);
    setPage(1);
    setShelfMenuOpen(false);
  };

  const columns: Column<ShelfCopy>[] = [
    ...(canMove ? [{
      key: "select",
      header: "Select",
      headerClassName: "table-column-heading-sr-only",
      className: "shelf-select-cell",
      mobileLabel: "Select",
      render: (copy: ShelfCopy) => (
        <label className="shelf-row-check">
          <input
            type="checkbox"
            aria-label={`Select ${copy.accessionNo}`}
            checked={selected.includes(copy.id)}
            onChange={(event) => setSelected((items) => event.target.checked ? [...items, copy.id] : items.filter((id) => id !== copy.id))}
          />
          <span className="sr-only">Select {copy.accessionNo}</span>
        </label>
      ),
    }] : []),
    {
      key: "title",
      header: "Book",
      mobilePrimary: true,
      render: (copy) => (
        <div className="staff-book-cell">
          <BookCover
            src={copy.book.coverImageUrl}
            title={copy.book.title}
            author={copy.book.author || undefined}
            className="staff-table-cover"
          />
          <div className="staff-book-cell__copy">
            <span className="staff-book-cell__title">{copy.book.title}</span>
            <span className="staff-book-cell__meta">{copy.book.author || "Author unavailable"}</span>
          </div>
        </div>
      ),
    },
    { key: "accessionNo", header: "Accession no.", className: "shelf-accession-cell", render: (copy) => copy.accessionNo },
    {
      key: "shelfLocation",
      header: "Shelf",
      render: (copy) => (
        <span className={`badge ${copy.shelfLocation ? "badge-neutral" : "badge-warn"}`}>
          {copy.shelfLocation ?? "Unassigned"}
        </span>
      ),
    },
    {
      key: "statusCondition",
      header: "Status + condition",
      render: (copy) => (
        <div className="shelf-status-cell">
          <div className="shelf-status-cell__badges">
            <StatusBadge status={copy.status} />
            <StatusBadge status={copy.conditionStatus} />
          </div>
          {copy.activeLoan && (
            <span className="shelf-status-cell__loan">
              {copy.activeLoan.borrowerName ?? "Borrowed"}
              {copy.activeLoan.dueDate && (
                <>
                  {" · "}
                  <time
                    className={new Date(copy.activeLoan.dueDate).getTime() < Date.now() ? "is-overdue" : undefined}
                    dateTime={copy.activeLoan.dueDate}
                  >
                    Due {copy.activeLoan.dueDate}
                  </time>
                </>
              )}
            </span>
          )}
        </div>
      ),
    },
    ...(canMove ? [{
      key: "actions",
      header: "Actions",
      render: (copy: ShelfCopy) => (
        <div className="table-actions">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditing(copy);
              setNewShelf(copy.shelfLocation ?? "");
              setSaveError(null);
            }}
          >
            Change shelf
          </Button>
        </div>
      ),
    }] : []),
  ];

  const refresh = () => { void copies.reload(); void overview.reload(); setSelected([]); };
  const saveSingle = async () => {
    if (!editing || !newShelf.trim() || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setSaveError(null);
    try {
      await booksService.updateCopyShelf(editing.id, newShelf);
      setEditing(null);
      refresh();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to update the shelf.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const noShelves = (overview.data?.shelves.length ?? 0) === 0;
  const saveBulk = async () => {
    if (!selected.length || !newShelf.trim() || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await booksService.updateCopiesShelf({ copyIds: selected, shelfLocation: newShelf });
      setBulkConfirm(false);
      refresh();
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <div className={hideHero ? "panel-content staff-books-panel" : "page staff-books-panel"}>
      {!hideHero && (
        <PageHero title="Shelf Locator" description="Find physical copies, check their status, and update shelf locations." compact />
      )}

      {overview.error && <ErrorState message={overview.error} onRetry={() => void overview.reload()} />}

      {overview.data && (
        <div className="shelf-summary-strip" role="region" aria-label="Shelf summary">
          <div className="shelf-summary-item">
            <MapPinned size={16} className="shelf-summary-item__icon" aria-hidden="true" />
            <span className="shelf-summary-item__copy">
              <strong className="shelf-summary-item__val">{overview.data.totalShelves.toLocaleString()}</strong>
              <span className="shelf-summary-item__label">Shelves</span>
            </span>
          </div>
          <div className="shelf-summary-item">
            <BookOpen size={16} className="shelf-summary-item__icon" aria-hidden="true" />
            <span className="shelf-summary-item__copy">
              <strong className="shelf-summary-item__val">{totalCopies.toLocaleString()}</strong>
              <span className="shelf-summary-item__label">Copies</span>
            </span>
          </div>
          <div className="shelf-summary-item shelf-summary-item--ok">
            <CheckCircle2 size={16} className="shelf-summary-item__icon" aria-hidden="true" />
            <span className="shelf-summary-item__copy">
              <strong className="shelf-summary-item__val">{totalAvailable.toLocaleString()}</strong>
              <span className="shelf-summary-item__label">Available</span>
            </span>
          </div>
          <button
            type="button"
            className={`shelf-summary-item shelf-summary-item--warn shelf-summary-item--btn${shelfLocation === "unassigned" ? " is-selected" : ""}`}
            aria-pressed={shelfLocation === "unassigned"}
            onClick={() => { setShelfLocation(shelfLocation === "unassigned" ? "" : "unassigned"); setPage(1); }}
          >
            <PackageCheck size={16} className="shelf-summary-item__icon" aria-hidden="true" />
            <span className="shelf-summary-item__copy">
              <strong className="shelf-summary-item__val">{unassignedCount.toLocaleString()}</strong>
              <span className="shelf-summary-item__label">Unassigned</span>
            </span>
          </button>
        </div>
      )}

      <div className="staff-books-toolbar">
        <div className="staff-books-toolbar__search">
          <SearchInput value={search} onChange={setSearch} placeholder="Search title, author, accession no. or shelf…" />
        </div>

        {overview.data && (
          <div ref={shelfDropdownRef} className="shelf-dropdown">
            <button
              type="button"
              className="shelf-dropdown__trigger"
              aria-haspopup="listbox"
              aria-expanded={shelfMenuOpen}
              aria-label="Filter by shelf"
              onClick={() => setShelfMenuOpen((open) => !open)}
            >
              <span className="shelf-dropdown__trigger-text">{currentShelfLabel}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>

            {shelfMenuOpen && (
              <div className="shelf-dropdown__menu" role="dialog" aria-label="Choose shelf">
                <div className="shelf-dropdown__search-wrap">
                  <input
                    type="search"
                    className="shelf-dropdown__search"
                    value={shelfSearch}
                    onChange={(event) => setShelfSearch(event.target.value)}
                    placeholder="Search shelves…"
                    aria-label="Search shelves"
                    autoFocus
                  />
                </div>
                <div className="shelf-dropdown__list" role="listbox" aria-label="Shelf options">
                  <button
                    type="button"
                    role="option"
                    aria-selected={shelfLocation === ""}
                    className={`shelf-dropdown__option${shelfLocation === "" ? " is-selected" : ""}`}
                    onClick={() => selectShelf("")}
                  >
                    <span>All shelves</span>
                    <span className="shelf-dropdown__option-count">{totalCopies}</span>
                  </button>
                  <button
                    type="button"
                    role="option"
                    aria-selected={shelfLocation === "unassigned"}
                    className={`shelf-dropdown__option${shelfLocation === "unassigned" ? " is-selected" : ""}`}
                    onClick={() => selectShelf("unassigned")}
                  >
                    <span>Unassigned</span>
                    <span className="shelf-dropdown__option-count">{unassignedCount}</span>
                  </button>
                  {filteredShelves.map((shelf) => (
                    <button
                      type="button"
                      key={shelf.name}
                      role="option"
                      aria-selected={shelfLocation === shelf.name}
                      className={`shelf-dropdown__option${shelfLocation === shelf.name ? " is-selected" : ""}`}
                      onClick={() => selectShelf(shelf.name)}
                    >
                      <span>{shelf.name}</span>
                      <span className="shelf-dropdown__option-count">{shelf.totalCopies}</span>
                    </button>
                  ))}
                  {filteredShelves.length === 0 && <p className="shelf-dropdown__empty">No shelves match.</p>}
                </div>
              </div>
            )}
          </div>
        )}

        <label className="staff-books-toolbar__filter">
          <span className="sr-only">Copy status</span>
          <select className="select" aria-label="Copy status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {["Available", "Borrowed", "Reserved", "Maintenance", "Lost"].map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>

        <label className="staff-books-toolbar__filter">
          <span className="sr-only">Copy condition</span>
          <select className="select" aria-label="Copy condition" value={condition} onChange={(event) => { setCondition(event.target.value); setPage(1); }}>
            <option value="">All conditions</option>
            {["Good", "Damaged"].map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>

      <div className="shelf-results-summary">
        <strong>{pagination?.total ?? rows.length} {pagination?.total === 1 || (!pagination && rows.length === 1) ? "copy" : "copies"}</strong>
        {activeFilters.length > 0 && (
          <div className="shelf-active-filters" aria-label="Active filters">
            {activeFilters.map((filter) => (
              <button type="button" key={filter.key} className="shelf-active-filter" onClick={filter.clear}>
                {filter.label}
                <X size={14} aria-hidden="true" />
                <span className="sr-only">Remove filter</span>
              </button>
            ))}
            <button
              type="button"
              className="shelf-clear-filters"
              onClick={() => { setSearch(""); setDebouncedSearch(""); setShelfLocation(""); setStatus(""); setCondition(""); setPage(1); }}
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      {copies.loading ? (
        <LoadingState rows={4} />
      ) : copies.error ? (
        <ErrorState message={copies.error} onRetry={() => void copies.reload()} />
      ) : (
        <div className="card">
          <DataTable columns={columns} rows={rows} rowKey={(copy) => copy.id} empty="No physical copies match." />
        </div>
      )}

      {pagination && (
        <Pagination
          page={pagination.page}
          totalPages={totalPages}
          from={pagination.total ? (page - 1) * pagination.limit + 1 : 0}
          to={Math.min(pagination.total, page * pagination.limit)}
          total={pagination.total}
          onPrev={() => setPage(Math.max(1, page - 1))}
          onNext={() => setPage(Math.min(totalPages, page + 1))}
          onPageChange={setPage}
        />
      )}

      {canMove && selected.length > 0 && (
        <div className="shelf-selection-bar" role="region" aria-label="Selected copies actions">
          <strong>{selected.length} selected</strong>
          <Button onClick={() => { setNewShelf(""); setBulkMoveOpen(true); }}>Move to shelf</Button>
          <Button variant="ghost" onClick={() => setSelected([])}>Clear</Button>
        </div>
      )}

      {editing && (
        <Modal
          size="confirm"
          title={`Change shelf for ${editing.accessionNo}`}
          onClose={busy ? () => undefined : () => setEditing(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
              <Button onClick={() => void saveSingle()} loading={busy} disabled={busy || !newShelf.trim()}>Save shelf</Button>
            </>
          }
        >
          <SelectField label="Shelf location" value={newShelf} onChange={(event) => setNewShelf(event.target.value)} required>
            <option value="">Choose a shelf</option>
            {(overview.data?.shelves ?? []).map((shelf) => <option key={shelf.name} value={shelf.name}>{shelf.name}</option>)}
          </SelectField>
          {noShelves && <Alert kind="info">Add a shelf first on <Link to={`${ROUTES.staff.books}?tab=shelf-list`}>Books → Shelves</Link>.</Alert>}
          {saveError && <Alert kind="error">{saveError}</Alert>}
        </Modal>
      )}

      {bulkMoveOpen && (
        <Modal
          size="confirm"
          title="Move selected copies"
          onClose={() => setBulkMoveOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setBulkMoveOpen(false)}>Cancel</Button>
              <Button disabled={!newShelf.trim()} onClick={() => { setBulkMoveOpen(false); setBulkConfirm(true); }}>Review move</Button>
            </>
          }
        >
          <SelectField label="Shelf location" value={newShelf} onChange={(event) => setNewShelf(event.target.value)} required>
            <option value="">Choose a shelf</option>
            {(overview.data?.shelves ?? []).map((shelf) => <option key={shelf.name} value={shelf.name}>{shelf.name}</option>)}
          </SelectField>
          {noShelves && <Alert kind="info">Add a shelf first on <Link to={`${ROUTES.staff.books}?tab=shelf-list`}>Books → Shelves</Link>.</Alert>}
        </Modal>
      )}

      {bulkConfirm && (
        <ConfirmDialog
          title={`Move ${selected.length} copies?`}
          message="All selected copies will be assigned to the chosen shelf."
          details={[{ label: "Copies", value: selected.length }, { label: "New shelf", value: newShelf }]}
          loading={busy}
          onClose={() => setBulkConfirm(false)}
          onConfirm={() => saveBulk()}
        />
      )}
    </div>
  );
}
