import { useParams } from "react-router-dom";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import Breadcrumbs from "@/components/navigation/Breadcrumbs";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as booksService from "@/services/booksService";
import BookCopiesPanel from "../components/BookCopiesPanel";

export default function BookCopiesPage() {
  const { bookId = "" } = useParams();
  const book = useAsync(() => booksService.getBook(bookId), [bookId]);
  if (book.loading && !book.data) return <div className="page"><LoadingState rows={4} /></div>;
  if (book.error || !book.data) return <div className="page"><ErrorState message={book.error ?? "Book not found."} onRetry={() => void book.reload()} /></div>;
  return (
    <div className="page">
      <Breadcrumbs items={[{ label: "Books", to: ROUTES.staff.books }, { label: book.data.title }]} />
      <PageHero
        eyebrow="Catalog"
        title={`Copies of ${book.data.title}`}
        description="Add copies, change their status and condition, and update shelf locations."
        leading={<BackButton fallback={ROUTES.staff.books} />}
        compact
      />
      <BookCopiesPanel bookId={bookId} />
    </div>
  );
}