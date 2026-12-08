import DataTable, { type Column } from "@/components/data-display/DataTable";
import Money from "@/components/data-display/Money";
import StatusBadge from "@/components/data-display/StatusBadge";
import AttentionBanner from "@/components/feedback/AttentionBanner";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import EmptyState from "@/components/feedback/EmptyState";
import StatStrip from "@/components/layout/StatStrip";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as finesService from "@/services/finesService";
import type { StaffFine } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate } from "@/utils/formatDate";
import { formatPeso } from "@/utils/formatCurrency";
import { WalletCards } from "lucide-react";

const COLUMNS: Column<StaffFine>[] = [
  { key: "fineType", header: "Type", render: (fine) => fine.fineTypeLabel ?? statusLabel(fine.fineType) },
  { key: "bookTitle", header: "Book" },
  { key: "amount", header: "Amount", render: (fine) => <Money value={fine.amount} /> },
  { key: "status", header: "Status", render: (fine) => <StatusBadge status={fine.status} /> },
  { key: "recordedAt", header: "Date", render: (fine) => formatDate(fine.recordedAt) },
];

export default function StudentPenaltiesPage() {
  const penalties = useAsync(() => finesService.getMyPenalties(), []);

  return (
    <div className="page">
      <PageHero
        title="Fines"
        description="Penalties are settled in cash at the library counter."
        compact
      />
      {penalties.loading && !penalties.data ? (
        <LoadingState rows={3} />
      ) : penalties.error ? (
        <ErrorState message={penalties.error} onRetry={() => void penalties.reload()} />
      ) : penalties.data ? (
        <div className="stack student-penalties-content">
          {penalties.data.totalBalance > 0 ? (
            <AttentionBanner
              level="urgent"
              title={`Unpaid fine balance: ${formatPeso(penalties.data.totalBalance)}`}
              actionLabel="View my books"
              actionTo={ROUTES.student.borrowings}
            >
              {penalties.data.message || "Pay in cash at the library counter to clear your balance and keep borrowing."}
            </AttentionBanner>
          ) : (
            <AttentionBanner level="success" title="No unpaid fines" compact>
              {penalties.data.message || "You have no outstanding penalties."}
            </AttentionBanner>
          )}
          <StatStrip label="Penalty balance" items={[
            {
              label: "Outstanding balance",
              value: <Money value={penalties.data.totalBalance} />,
              hint: "Pay at the library counter",
              icon: WalletCards,
              tone: penalties.data.totalBalance > 0 ? "red" : "green",
            },
          ]} />
          {penalties.data.fines.length === 0 ? (
            <EmptyState title="No current penalties." />
          ) : (
            <div className="card card-pad student-penalties-table">
              <DataTable columns={COLUMNS} rows={penalties.data.fines} rowKey={(fine) => fine.id} empty="No current penalties." />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
