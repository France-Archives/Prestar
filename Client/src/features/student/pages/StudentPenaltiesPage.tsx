import DataTable, { type Column } from "@/components/data-display/DataTable";
import Money from "@/components/data-display/Money";
import StatusBadge from "@/components/data-display/StatusBadge";
import AttentionBanner from "@/components/feedback/AttentionBanner";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import StatStrip from "@/components/layout/StatStrip";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import { ROUTES } from "@/app/routeConfig";
import { useAsync } from "@/hooks/useAsync";
import * as finesService from "@/services/finesService";
import type { StaffFine } from "@/types";
import { statusLabel } from "@/utils/constants";
import { formatDate, formatDateTime } from "@/utils/formatDate";
import { describeError } from "@/utils/errors";
import Spinner from "@/components/ui/Spinner";
import { CheckCircle2, WalletCards } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { formatPeso } from "@/utils/formatCurrency";

const POLL_MS = 3000;
const MAX_TRIES = 10;
const CASH_ONLY_NOTE = "Penalties are settled in cash at the library counter.";
const ONLINE_NOTE = "Pay online (GCash, Maya or card) or in cash at the library counter.";

export default function StudentPenaltiesPage() {
  const penalties = useAsync(() => finesService.getMyPenalties(), []);
  const [searchParams, setSearchParams] = useSearchParams();
  // Read the return flag once, then drop it from the URL so a refresh does not repeat the note.
  const [returned] = useState(() => searchParams.get("payment"));
  const [returnedFine] = useState(() => searchParams.get("fine"));
  const [dismissed, setDismissed] = useState(false);
  const [tries, setTries] = useState(0);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  useEffect(() => {
    if (!searchParams.has("payment") && !searchParams.has("fine")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("payment");
    next.delete("fine");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const paidFine = returned === "done" && returnedFine
    ? penalties.data?.fines.find((f) => f.id === returnedFine && f.status === "PAID")
    : undefined;
  const waiting = returned === "done" && !!returnedFine && !paidFine && !!penalties.data;

  // Poll quietly (reload keeps the table on screen) until Xendit's result lands; shortcut: 10 tries, 3s apart.
  useEffect(() => {
    if (!waiting || penalties.loading || tries >= MAX_TRIES) return;
    const timer = setTimeout(() => { setTries((t) => t + 1); void penalties.reload(); }, POLL_MS);
    return () => clearTimeout(timer);
  }, [waiting, penalties.loading, penalties.reload, tries]);

  const gaveUp = waiting && tries >= MAX_TRIES && !penalties.loading;

  const online = penalties.data?.onlinePayment?.enabled === true;

  const payOnline = async (fine: StaffFine) => {
    setPayingId(fine.id);
    setPayError(null);
    try {
      const { checkoutUrl } = await finesService.payOnline(fine.id);
      window.location.assign(checkoutUrl);
    } catch (error) {
      setPayError(describeError(error));
      setPayingId(null);
    }
  };

  const columns: Column<StaffFine>[] = [
    { key: "bookTitle", header: "Book" },
    { key: "fineType", header: "Reason", render: (fine) => fine.fineTypeLabel ?? statusLabel(fine.fineType) },
    { key: "recordedAt", header: "Date", render: (fine) => formatDate(fine.recordedAt) },
    {
      key: "amount",
      header: "Amount",
      render: (fine) => fine.status === "UNPAID" && online && fine.onlineFee !== undefined && fine.onlineTotal !== undefined
        ? <div>
            <Money value={fine.amount} />
            <p className="subtle"><Money value={fine.amount} /> + <Money value={fine.onlineFee} /> online fee = <Money value={fine.onlineTotal} /></p>
          </div>
        : <Money value={fine.amount} />,
    },
    {
      key: "status",
      header: "Status",
      render: (fine) => (
        <div>
          <StatusBadge status={fine.status} />
          {fine.status === "PAID" && fine.paymentMethod && (
            <p className="subtle">{fine.paymentMethod === "Online" ? "Paid online" : "Paid in cash"}</p>
          )}
        </div>
      ),
    },
    ...(online ? [{
      key: "actions",
      header: "",
      render: (fine: StaffFine) => fine.status === "UNPAID" && fine.onlineTotal !== undefined ? (
        <Button size="sm" loading={payingId === fine.id} disabled={payingId !== null} onClick={() => void payOnline(fine)}>
          {fine.onlinePending ? "Continue payment" : "Pay online"}
        </Button>
      ) : null,
    }] : []),
  ];

  return (
    <div className="page">
      <PageHero
        title="Fines"
        description={online ? ONLINE_NOTE : CASH_ONLY_NOTE}
        compact
      />
      {penalties.loading && !penalties.data ? (
        <LoadingState rows={3} />
      ) : penalties.error ? (
        <ErrorState message={penalties.error} onRetry={() => void penalties.reload()} />
      ) : penalties.data ? (
        <div className="stack student-penalties-content">
          {paidFine && !dismissed && (
            <div className="card card-pad stack" role="status">
              <h2><CheckCircle2 aria-hidden="true" style={{ color: "var(--tone-success-text)", verticalAlign: "-0.15em" }} /> Payment successful</h2>
              <p><Money value={paidFine.paidAmount + (paidFine.paidFee ?? 0)} /> paid online for “{paidFine.bookTitle}”</p>
              {paidFine.receiptNo && <p className="subtle">Reference {paidFine.receiptNo}</p>}
              {paidFine.paidAt && <p className="subtle">{formatDateTime(paidFine.paidAt)}</p>}
              <p className="subtle">This fine no longer blocks borrowing.</p>
              <div><Button size="sm" onClick={() => setDismissed(true)}>Done</Button></div>
            </div>
          )}
          {waiting && !gaveUp && <Alert kind="info"><Spinner size={14} label="Confirming" /> Confirming your payment…</Alert>}
          {gaveUp && <Alert kind="info"><strong>Not confirmed yet.</strong> We haven't received confirmation from Xendit yet. If you paid, it will show here shortly — refresh this page in a minute.</Alert>}
          {returned === "done" && !returnedFine && <Alert kind="info"><strong>Checking your payment…</strong> It can take a minute to show. If you paid, refresh this page in a minute.</Alert>}
          {returned === "cancelled" && <Alert kind="info">Payment cancelled. You can try again or pay in cash.</Alert>}
          {payError && <Alert kind="error">{payError}</Alert>}
          {penalties.data.totalBalance > 0 ? (
            <AttentionBanner
              level="urgent"
              title={`Unpaid fine balance: ${formatPeso(penalties.data.totalBalance)}`}
              actionLabel="View my books"
              actionTo={ROUTES.student.borrowings}
            >
              {penalties.data.message || (online ? ONLINE_NOTE : "Please pay in cash at the library counter.")}
            </AttentionBanner>
          ) : (
            <AttentionBanner level="success" title="No unpaid fines" compact />
          )}
          <StatStrip label="Fine balance" items={[
            {
              label: "Outstanding balance",
              value: <Money value={penalties.data.totalBalance} />,
              hint: penalties.data.totalBalance > 0
                ? (online ? "Pay online or at the library counter" : "Pay in cash at the library counter")
                : "No daily late fines — fines apply only to damaged (₱100–₱200) or lost books.",
              icon: WalletCards,
              tone: penalties.data.totalBalance > 0 ? "red" : "green",
            },
          ]} />
          <section className="stack student-fines-history" aria-label="Fine history">
            <h2 className="student-fines-history__heading">Fine history</h2>
            {penalties.data.fines.length === 0 ? (
              <EmptyState title="No fines yet." />
            ) : (
              <div className="card card-pad student-penalties-table">
                <DataTable columns={columns} rows={penalties.data.fines} rowKey={(fine) => fine.id} empty="No fines yet." />
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
