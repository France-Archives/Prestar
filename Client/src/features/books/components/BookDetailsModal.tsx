import { useEffect, useRef, useState } from "react";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import { useAsync } from "@/hooks/useAsync";
import * as booksService from "@/services/booksService";
import type { BookDetail } from "@/types";
import BookCover from "./BookCover";
import {
  BookActionPanel,
  BookAvailabilityBlock,
  BookCategoryChip,
  BookFactsGrid,
} from "./BookDetailParts";
import "./BookDetailsModal.css";

interface ContentProps {
  book: BookDetail;
  reload: () => void;
  /** Called right before navigating away (the modal uses it to close itself). */
  onNavigate?: () => void;
  /** Bigger cover and wider layout for the full page. */
  large?: boolean;
  /** Modal layout: shows the 3D cover stage and the More info action. */
  modal?: boolean;
}

/** Book facts + the role-specific actions. Shared by the details PAGE and the details MODAL. */
export function BookDetailsContent({ book, reload, onNavigate, large = false, modal = false }: ContentProps) {
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [descriptionCanExpand, setDescriptionCanExpand] = useState(false);
  const descriptionRef = useRef<HTMLParagraphElement>(null);

  const authors = book.authors.map((a) => a.name).join(", ") || "Unknown author";

  useEffect(() => {
    const description = descriptionRef.current;
    if (!large || !description || descriptionExpanded) return;

    const updateDescriptionLength = () => {
      setDescriptionCanExpand(description.scrollHeight > description.clientHeight + 1);
    };

    updateDescriptionLength();
    const observer = new ResizeObserver(updateDescriptionLength);
    observer.observe(description);
    return () => observer.disconnect();
  }, [book.description, descriptionExpanded, large]);

  if (modal) {
    return (
      <div className="bk-detail bk-detail--modal bk-modal-layout">
        <div className="bk-modal__cover-card">
          <div className="bk-modal__cover-group">
            <BookCover src={book.coverImageUrl} title={book.title} author={authors} className="bk-modal__cover-art" />
            <div className="bk-modal__cover-reflect" aria-hidden="true">
              <BookCover src={book.coverImageUrl} title={book.title} author={authors} className="bk-modal__cover-art bk-modal__cover-art--reflect" />
            </div>
          </div>
        </div>

        <div className="bk-detail__body bk-modal__body">
          <header className="bk-detail__head bk-modal__head">
            <BookCategoryChip name={book.category?.name ?? "Book"} />
            <p className="subtle">by <strong>{authors}</strong></p>
          </header>

          <BookAvailabilityBlock availability={book.availability} isArchived={book.isArchived} />

          {book.description && (
            <p className="bk-detail__desc bk-modal__description" id="bk-modal-description">
              {book.description}
            </p>
          )}

          <BookFactsGrid book={book} />

          <BookActionPanel
            book={book}
            authors={authors}
            reload={reload}
            onNavigate={onNavigate}
            showMoreInfo
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`bk-detail${large ? " bk-detail--page" : ""}`}>
      <div className="bk-detail__cover">
        <BookCover src={book.coverImageUrl} title={book.title} author={authors} />
      </div>

      <div className="bk-detail__body bk-modal__body">
        <header className="bk-detail__head bk-modal__head">
          <BookCategoryChip name={book.category?.name} />
        </header>

        <BookAvailabilityBlock availability={book.availability} isArchived={book.isArchived} />

        {book.description && (
          <div className="bk-detail__description">
            <p
              ref={large ? descriptionRef : undefined}
              className={`bk-detail__desc bk-modal__description${large && descriptionExpanded ? " is-expanded" : ""}`}
            >
              {book.description}
            </p>
            {large && descriptionCanExpand && (
              <button
                type="button"
                className="bk-detail__read-more"
                aria-expanded={descriptionExpanded}
                onClick={() => setDescriptionExpanded((expanded) => !expanded)}
              >
                {descriptionExpanded ? "Read less" : "Read more"}
              </button>
            )}
          </div>
        )}

        <BookFactsGrid book={book} />

        <BookActionPanel
          book={book}
          authors={authors}
          reload={reload}
          onNavigate={onNavigate}
          showMoreInfo={false}
        />
      </div>
    </div>
  );
}

interface ModalProps {
  bookId: string;
  /** Known from the card, so the dialog is labelled immediately while details load. */
  title: string;
  onClose: () => void;
}

/** Netflix-style details popup over a dimmed, blurred page. Esc, the close button and a click outside all close it. */
export default function BookDetailsModal({ bookId, title, onClose }: ModalProps) {
  const { data: book, loading, error, reload } = useAsync(() => booksService.getBook(bookId), [bookId]);
  return (
    <Modal title={book?.title ?? title} size="lg" onClose={onClose} className="book-details-dialog">
      {loading && !book ? (
        <div className="bk-modal__state">
          <LoadingState rows={3} />
        </div>
      ) : error || !book ? (
        <div className="bk-modal__state">
          <ErrorState message={error ?? "Book not found."} onRetry={() => void reload()} />
        </div>
      ) : (
        <BookDetailsContent book={book} reload={() => void reload()} onNavigate={onClose} modal />
      )}
    </Modal>
  );
}