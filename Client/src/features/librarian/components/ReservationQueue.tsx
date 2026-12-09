import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import { DeadlineCell } from "@/features/student/components/BookTracker";
import type { StaffReservation } from "@/types";
import { formatDate } from "@/utils/formatDate";

interface ReservationQueueProps {
  rows: StaffReservation[];
  empty?: string;
}

// Queue order is FIFO by reservedAt, then id. The position is computed by the backend.
export default function ReservationQueue({ rows, empty = "No reservations here." }: ReservationQueueProps) {
  const columns: Column<StaffReservation>[] = [
    { key: "bookTitle", header: "Book" },
    { key: "student", header: "Student", render: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.studentNumber ?? "—"})` },
    { key: "requestedDurationDays", header: "Duration", render: (r) => r.requestedDurationDays === null ? "—" : `${r.requestedDurationDays} days` },
    { key: "queuePosition", header: "Position", render: (r) => (r.status === "WAITING" ? r.queuePosition : "—") },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    { key: "reservedAt", header: "Reserved", render: (r) => formatDate(r.reservedAt) },
    {
      key: "pickupDeadline",
      header: "Offer expires",
      render: (r) => (
        <DeadlineCell
          startDate={r.reservedAt}
          deadlineDate={r.pickupDeadline}
          open={r.status === "OFFERED"}
        />
      ),
    },
    { key: "offeredCopy", header: "Held copy", render: (r) => r.offeredCopy?.barcode ?? "—" },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} empty={empty} />;
}