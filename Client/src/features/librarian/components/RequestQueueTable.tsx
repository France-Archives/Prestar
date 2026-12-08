import Button from "@/components/common/Button";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import type { BookToRelease } from "@/types";
import { formatDate } from "@/utils/formatDate";
import { formatCopyLocation } from "@/utils/formatCopyLocation";

interface RequestQueueTableProps {
  rows: BookToRelease[];
  onOpen: (request: BookToRelease) => void;
  pageSize?: number;
}

export default function RequestQueueTable({ rows, onOpen, pageSize }: RequestQueueTableProps) {
  const columns: Column<BookToRelease>[] = [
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
    { key: "book", header: "Book", render: (request) => request.book.title },
    { key: "copy", header: "Copy", render: (request) => request.copy.barcode || null },
    {
      key: "shelfLocation",
      header: "Shelf",
      render: ({ copy }) => formatCopyLocation(copy),
    },
    { key: "requestedDurationDays", header: "Loan", render: (request) => request.requestedDurationDays ? `${request.requestedDurationDays} days` : null },
    { key: "approvedAt", header: "Approved", render: (request) => request.approvedAt ? formatDate(request.approvedAt) : null },
    { key: "pickupDeadline", header: "Pickup by", render: (request) => request.pickupDeadline ? formatDate(request.pickupDeadline) : null },
    { key: "status", header: "Status", render: (request) => <StatusBadge status={request.status} /> },
    {
      key: "actions",
      header: "Actions",
      render: (request) => (
        <div className="table-actions">
          <Button size="sm" onClick={() => onOpen(request)}>
            Open
          </Button>
        </div>
      ),
    },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(request) => request.requestId || request.reservationId || request.book.id} empty="No books waiting for release." pageSize={pageSize} />;
}