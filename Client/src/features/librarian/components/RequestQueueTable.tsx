import { useMemo } from "react";
import Button from "@/components/common/Button";
import BookCover from "@/features/books/components/BookCover";
import { DeadlineCell } from "@/features/student/components/BookTracker";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import type { BookToRelease } from "@/types";
import { formatDate } from "@/utils/formatDate";
import { formatCopyLocation } from "@/utils/formatCopyLocation";

interface RequestQueueTableProps {
  rows: BookToRelease[];
  onOpen: (request: BookToRelease) => void;
  pageSize?: number;
  showCovers?: boolean;
  /** Adds a checkbox column (batch release). */
  selection?: { selected: Set<string>; onToggle: (request: BookToRelease, on: boolean) => void };
}

export default function RequestQueueTable({ rows, onOpen, pageSize, showCovers = false, selection }: RequestQueueTableProps) {
  // Client-side sort: nearest pickup deadline first.
  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      const da = a.pickupDeadline ? new Date(a.pickupDeadline).getTime() : Number.POSITIVE_INFINITY;
      const db = b.pickupDeadline ? new Date(b.pickupDeadline).getTime() : Number.POSITIVE_INFINITY;
      return da - db;
    });
  }, [rows]);

  const columns: Column<BookToRelease>[] = [
    ...(selection ? [{
      key: "select",
      header: "Pick",
      render: (request: BookToRelease) => (
        <input
          type="checkbox"
          aria-label={`Select ${request.book.title}`}
          checked={selection.selected.has(request.requestId)}
          onChange={(e) => selection.onToggle(request, e.target.checked)}
        />
      ),
    }] : []),
    {
      key: "student",
      header: "Student",
      mobilePrimary: true,
      render: (request) => (
        <div className="return-student-cell">
          <strong>{request.student.firstName} {request.student.lastName}</strong>
          <span className="subtle">{request.student.studentNumber}</span>
        </div>
      ),
    },
    {
      key: "book",
      header: "Book",
      render: (request) => {
        const qty = request.quantity ?? 1;
        const badge = qty > 1 ? <span className="qty-badge" title={`${qty} copies`}>×{qty}</span> : null;
        return showCovers ? (
          <div className="release-table-book">
            <BookCover src={request.book.coverImageUrl ?? null} title={request.book.title} className="release-table-cover" />
            <span className="release-table-book__title">{request.book.title}</span>
            {badge}
          </div>
        ) : (
          <span className="request-book-cell">
            <span>{request.book.title}</span>
            {badge}
          </span>
        );
      },
    },
    {
      key: "copy",
      header: "Copy",
      render: (request) => {
        if (request.copies && request.copies.length > 1) {
          return request.copies.map((c) => c.barcode).filter(Boolean).join(", ");
        }
        return request.copy.barcode || null;
      },
    },
    {
      key: "shelfLocation",
      header: "Shelf",
      render: ({ copy }) => formatCopyLocation(copy),
    },
    { key: "requestedDurationDays", header: "Loan", render: (request) => request.requestedDurationDays ? `${request.requestedDurationDays} days` : null },
    { key: "approvedAt", header: "Approved", render: (request) => request.approvedAt ? formatDate(request.approvedAt) : null },
    {
      key: "pickupDeadline",
      header: "Pickup by",
      render: (request) => (
        <DeadlineCell
          startDate={request.approvedAt}
          deadlineDate={request.pickupDeadline}
          open={request.status === "APPROVED" || request.status === "OFFERED"}
        />
      ),
    },
    { key: "status", header: "Status", render: (request) => <StatusBadge status={request.status} /> },
    {
      key: "actions",
      header: "Actions",
      render: (request) => (
        <div className="table-actions">
          <Button size="sm" onClick={() => onOpen(request)}>
            Handover
          </Button>
        </div>
      ),
    },
  ];
  return <DataTable columns={columns} rows={sortedRows} rowKey={(request) => request.requestId || request.reservationId || request.book.id} empty="No books waiting for release." pageSize={pageSize} />;
}