import { Link, useParams } from "react-router-dom";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as booksService from "@/services/booksService";
import BookCard from "../components/BookCard";
import { BookDetailsContent } from "../components/BookDetailsModal";

// Full-page version of the book details (deep links, bookmarks). The catalog opens the same content in a modal.
export default function BookDetailsPage() {
  const { bookId = "" } = useParams();
  const { data: book, loading, error, reload } = useAsync(() => booksService.getBook(bookId), [bookId]);
  const categoryId = book?.category?.id ?? "";
  const related = useAsync(
    async () => {
      if (!categoryId) return [];
      const page = await booksService.listBooks({ categoryId, pageSize: 6 });
      return page.data.filter((item) => item.id !== bookId).slice(0, 4);
    },
    [categoryId, bookId],
  );

  // Also treat "data from a different book" as loading, so a previous title never flashes.
  if (loading && (!book || book.id !== bookId)) return <div className="page"><LoadingState rows={4} /></div>;
  if (error || !book) return <div className="page"><ErrorState message={error ?? "Book not found."} onRetry={() => void reload()} /></div>;

  const authors = book.authors.map((a) => a.name).join(", ") || "Unknown author";
  const relatedBooks = related.data ?? [];

  return (
    <div className="page book-details-page">
      <PageHero
        title={book.title}
        description={`by ${authors}`}
        leading={<BackButton fallback={ROUTES.student.books} />}
        compact
      />
      <BookDetailsContent book={book} reload={() => void reload()} large />
      {book.category?.name && relatedBooks.length > 0 && (
        <section className="book-details-related" aria-label={`More in ${book.category.name}`}>
          <div className="book-details-related__head">
            <h2>More in {book.category.name}</h2>
            <Link to={ROUTES.student.books} className="bk-modal__review-link">
              Browse catalog →
            </Link>
          </div>
          <div className="book-details-related__grid">
            {relatedBooks.map((item) => (
              <BookCard
                key={item.id}
                id={item.id}
                title={item.title}
                author={item.authors.map((a) => a.name).join(", ")}
                coverUrl={item.coverImageUrl}
                href={ROUTES.student.bookDetails(item.id)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}