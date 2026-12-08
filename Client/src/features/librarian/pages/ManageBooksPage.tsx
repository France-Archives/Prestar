import { useEffect, useState } from "react";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import Modal from "@/components/ui/Modal";
import AvailabilityBadge from "@/features/books/components/AvailabilityBadge";
import BookCover from "@/features/books/components/BookCover";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import { useAuth } from "@/hooks/useAuth";
import * as booksService from "@/services/booksService";
import type { BookDetail } from "@/types";
import { formatPeso } from "@/utils/formatCurrency";
import { can } from "@/utils/permissions";
import BookForm from "../components/BookForm";
import BookCopiesPanel from "../components/BookCopiesPanel";

const PAGE_SIZE = 10;
type Dialog = { kind: "form"; book: BookDetail | null } | { kind: "archive"; book: BookDetail } | { kind: "copies"; book: BookDetail } | null;

export function ManageBooksPanel() {
  return <ManageBooksPage hideHero />;
}

/** Catalog staff list of archived titles, each with a Restore action. */
export function ArchivedBooksPanel() {
  return <ManageBooksPage hideHero archived />;
}

export default function ManageBooksPage({ hideHero = false, archived = false }: { hideHero?: boolean; archived?: boolean } = {}) {
  const toast = useToast();
  const { user } = useAuth();
  const canManage = can(user, "CATALOG_MANAGE");
  const canAdd = canManage && !archived;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [recentlyArchived, setRecentlyArchived] = useState<BookDetail[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const books = useAsync(
    () => (archived ? booksService.listArchivedBooks : booksService.listBooksForStaff)({
      search: debouncedSearch || undefined,
      categoryId: categoryId || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [debouncedSearch, categoryId, page, archived],
  );
  const categories = useAsync(() => booksService.listCategories(), []);
  const authors = useAsync(() => booksService.listAuthors(), []);
  const meta = books.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;
  const loadedBooks = books.data?.data ?? [];
  const localArchived = recentlyArchived.filter((book) => {
    if (archived) return false;
    if (loadedBooks.some((loaded) => loaded.id === book.id)) return false;
    if (categoryId && book.category?.id !== categoryId) return false;
    const query = debouncedSearch.toLocaleLowerCase();
    return !query || [book.title, book.isbn ?? "", book.publisher ?? "", ...book.authors.map((author) => author.name)]
      .join(" ")
      .toLocaleLowerCase()
      .includes(query);
  });
  const visibleBooks = [...localArchived, ...loadedBooks];

  const openForm = (book: BookDetail | null) => setDialog({ kind: "form", book });
  const renderActions = (book: BookDetail) => {
    const edit = () => openForm(book);
    const copies = () => setDialog({ kind: "copies", book });
    const archive = () => setDialog({ kind: "archive", book });
    return (
      <div className="manage-books-actions">
        <div className="table-actions manage-books-actions__desktop">
          {canManage && <Button variant="secondary" size="sm" onClick={edit}>Edit</Button>}
          <Button variant="secondary" size="sm" onClick={copies}>Copies</Button>
          {canManage && <Button variant={book.isArchived ? "secondary" : "danger-outline"} size="sm" onClick={archive}>{book.isArchived ? "Restore" : "Archive"}</Button>}
        </div>
        <details
          className="book-actions-menu"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('[role="menuitem"]')) event.currentTarget.open = false;
          }}
        >
          <summary className="btn btn-secondary book-actions-menu__trigger" aria-haspopup="menu" aria-label={`Actions for ${book.title}`}>⋯</summary>
          <div className="book-actions-menu__items" role="menu" aria-label={`Actions for ${book.title}`}>
            {canManage && <button type="button" role="menuitem" onClick={edit}>Edit</button>}
            <button type="button" role="menuitem" onClick={copies}>Copies</button>
            {canManage && <button type="button" role="menuitem" className={!book.isArchived ? "book-actions-menu__archive" : undefined} onClick={archive}>{book.isArchived ? "Restore" : "Archive"}</button>}
          </div>
        </details>
      </div>
    );
  };

  const columns: Column<BookDetail>[] = [
    {
      key: "title",
      header: "Book",
      mobilePrimary: true,
      render: (book) => {
        const authorNames = book.authors.map((author) => author.name).join(", ");
        return (
          <div className="staff-book-cell">
            <BookCover
              src={book.coverImageUrl}
              title={book.title}
              author={authorNames || undefined}
              className="staff-table-cover"
            />
            <div className="staff-book-cell__copy">
              <span className="staff-book-cell__title">{book.title}</span>
              {book.price && <span className="staff-book-cell__meta">{formatPeso(Number(book.price))}</span>}
            </div>
          </div>
        );
      },
    },
    { key: "authors", header: "Author", render: (book) => book.authors.map((author) => author.name).join(", ") || "—" },
    { key: "isbn", header: "ISBN", render: (book) => book.isbn || "—" },
    { key: "category", header: "Category", render: (book) => book.category?.name ?? "—" },
    { key: "availability", header: "Copies", render: (book) => (
      <div className="book-copy-status">
        <strong>{book.availability.availableCopies} / {book.availability.totalUsableCopies}</strong>
        <AvailabilityBadge availability={book.availability} />
      </div>
    ) },
    { key: "isArchived", header: "Status", render: (book) => book.isArchived
      ? <span className="badge badge-neutral">Archived</span>
      : <span className="badge badge-ok">Active</span> },
    { key: "actions", header: "Actions", render: renderActions },
  ];

  return (
    <div className={hideHero ? "panel-content staff-books-panel manage-books-page" : "page staff-books-panel manage-books-page"}>
      {!hideHero && (
        <PageHero
          title="Books"
          description="Search and browse the catalog. Titles with active loans, requests, or reservations cannot be archived."
          compact
          actions={canAdd ? <Button onClick={() => openForm(null)}>Add book</Button> : undefined}
        />
      )}
      <div className="staff-books-toolbar">
        <div className="staff-books-toolbar__search">
          <SearchInput
            value={search}
            onChange={(value) => {
              setSearch(value.slice(0, 100));
            }}
            placeholder="Search title, ISBN, publisher, or author…"
          />
        </div>
        <label className="staff-books-toolbar__filter">
          <span className="sr-only">Filter by category</span>
          <select
            className="select"
            value={categoryId}
            onChange={(event) => {
              setCategoryId(event.target.value);
              setPage(1);
            }}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {(categories.data ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        {hideHero && canAdd && (
          <div className="staff-books-toolbar__action">
            <Button onClick={() => openForm(null)}>Add book</Button>
          </div>
        )}
      </div>
      <p className="staff-books-hint">{archived
        ? "Archived titles are hidden from students. Restore one to return it and its copies to the catalog."
        : "Archived titles move to the Archived tab. Use Copies to add copies or update status and condition."}</p>
      {categories.error && <p className="subtle" role="status">Category filtering is unavailable: {categories.error}</p>}

      {books.loading ? (
        <LoadingState rows={4} />
      ) : books.error ? (
        <ErrorState message={books.error} onRetry={() => void books.reload()} />
      ) : (
        <div className="manage-books-results">
          <div className={`card manage-books-table${visibleBooks.length > 0 ? " has-rows" : ""}`}>
            <DataTable
              key={page}
              columns={columns}
              rows={visibleBooks}
              rowKey={(book) => book.id}
              rowClassName={(book) => book.isArchived ? "book-row-archived" : undefined}
              empty={archived ? "No archived books match." : "No books match."}
              pageSize={PAGE_SIZE}
            />
          </div>
          {visibleBooks.length > 0 && (
            <div className="manage-books-mobile" aria-label="Books">
              {visibleBooks.map((book) => (
                <article className={`card manage-book-mobile-card${book.isArchived ? " is-archived" : ""}`} key={book.id}>
                  <BookCover
                    src={book.coverImageUrl}
                    title={book.title}
                    author={book.authors.map((author) => author.name).join(", ") || undefined}
                    className="staff-mobile-cover"
                  />
                  <div className="manage-book-mobile-content">
                    <div className="manage-book-mobile-head">
                      <h2>{book.title}</h2>
                      {book.isArchived
                        ? <span className="badge badge-neutral">Archived</span>
                        : <span className="badge badge-ok">Active</span>}
                    </div>
                    <p>{book.authors.map((author) => author.name).join(", ") || "—"}</p>
                    <dl>
                      <div><dt>ISBN</dt><dd>{book.isbn || "—"}</dd></div>
                      <div><dt>Category</dt><dd>{book.category?.name ?? "—"}</dd></div>
                      <div><dt>Copies</dt><dd>{book.availability.availableCopies} / {book.availability.totalUsableCopies}</dd></div>
                    </dl>
                    {book.price && <p className="book-list-price">{formatPeso(Number(book.price))}</p>}
                    {renderActions(book)}
                  </div>
                </article>
              ))}
            </div>
          )}
          {meta && (
            <Pagination
              page={meta.page}
              totalPages={totalPages}
              from={meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1}
              to={Math.min(meta.total, meta.page * meta.pageSize)}
              total={meta.total}
              onPrev={() => setPage(Math.max(1, page - 1))}
              onNext={() => setPage(Math.min(totalPages, page + 1))}
              onPageChange={setPage}
            />
          )}
        </div>
      )}
      {!canManage && <p className="manage-books-readonly">Catalog management actions are only available to staff with catalog access.</p>}
      {dialog?.kind === "form" && (
        <BookForm
          book={dialog.book}
          categories={categories.data ?? []}
          authors={authors.data ?? []}
          authorsLoading={authors.loading}
          authorsError={authors.error}
          onRetryAuthors={() => void authors.reload()}
          onClose={() => setDialog(null)}
          onDone={() => void books.reload()}
        />
      )}
      {dialog?.kind === "copies" && <Modal title={`Copies of ${dialog.book.title}`} size="data" onClose={() => setDialog(null)} className="book-copies-modal">
        <BookCopiesPanel bookId={dialog.book.id} />
      </Modal>}
      {dialog?.kind === "archive" && (
        <ConfirmDialog
          title={`${dialog.book.isArchived ? "Restore" : "Archive"} ${dialog.book.title}?`}
          message={dialog.book.isArchived
            ? `${dialog.book.title} will appear in the student catalog again.`
            : `${dialog.book.title} will be hidden from students; loans and history will be kept.`}
          variant={dialog.book.isArchived ? "normal" : "destructive"}
          confirmLabel={dialog.book.isArchived ? "Restore book" : "Archive book"}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const updated = await booksService.updateBook(dialog.book.id, { isArchived: !dialog.book.isArchived });
            setRecentlyArchived((current) => updated.isArchived
              ? [...current.filter((book) => book.id !== updated.id), updated]
              : current.filter((book) => book.id !== updated.id));
            toast.success(dialog.book.isArchived ? "Book restored." : "Book archived. History is kept.");
            await books.reload();
          }}
        />
      )}
    </div>
  );
}
