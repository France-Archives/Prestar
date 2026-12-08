import { useEffect, useState } from "react";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import Modal from "@/components/ui/Modal";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import BookCover from "@/features/books/components/BookCover";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as librarianService from "@/services/librarianService";
import type { ReturnResult, StaffLoan } from "@/types";
import StatusBadge from "@/components/data-display/StatusBadge";
import { describeError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";
import { formatPeso } from "@/utils/formatCurrency";
import ReturnConditionForm from "../components/ReturnConditionForm";
import StudentCodeLookup, { type FoundStudent } from "../components/StudentCodeLookup";

const PAGE_SIZE = 15;
type Tab = "active" | "overdue" | "closed";
type Dialog = { kind: "return" | "lost"; loan: StaffLoan } | null;

export function ReturnsPanel() {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("active");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selectedStudentKey, setSelectedStudentKey] = useState<string | null>(null);
  const [lostBusy, setLostBusy] = useState(false);
  const [found, setFound] = useState<FoundStudent | null>(null);
  // Active and overdue loans are bounded by what is out right now, so they load whole and are grouped here.
  const activeList = useAsync(() => librarianService.listActiveLoans(), []);
  // Closed loans only ever grow, so the Server pages and searches them (the search box already debounces). A scanned student is searched by number.
  const closedSearch = found ? found.studentNumber : search.trim();
  // The page belongs to the search it was chosen under, so a new search is back to page 1 with no extra request.
  const [paged, setPaged] = useState({ key: closedSearch, page: 1 });
  const page = paged.key === closedSearch ? paged.page : 1;
  const setPage = (next: number) => setPaged({ key: closedSearch, page: next });
  const closedList = useAsync(
    () => librarianService.listClosedLoansPage({ search: closedSearch || undefined, page, pageSize: PAGE_SIZE }),
    [closedSearch, page],
  );
  const closedMeta = closedList.data?.meta;
  const closedPages = closedMeta ? Math.max(1, Math.ceil(closedMeta.total / closedMeta.pageSize)) : 1;
  // Recording a return can empty the last page, so step back instead of showing nothing.
  useEffect(() => {
    if (!closedList.loading && closedList.data && closedList.data.data.length === 0 && page > closedPages) setPage(closedPages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closedList.loading, closedList.data, page, closedPages]);
  const reloadAll = async () => { await Promise.all([activeList.reload(), closedList.reload()]); };
  const list = tab === "closed" ? closedList : activeList;

  const all = activeList.data ?? [];
  const needle = search.trim().toLocaleLowerCase();
  const sameStudent = (loan: StaffLoan) => loan.student.studentNumber.toLocaleLowerCase() === found?.studentNumber.toLocaleLowerCase();
  const active = found ? all.filter(sameStudent) : all.filter((loan) => (
    `${loan.student.firstName} ${loan.student.lastName}`.toLocaleLowerCase().includes(needle)
    || loan.student.studentNumber.toLocaleLowerCase().includes(needle)
    || loan.copyBarcode.toLocaleLowerCase().includes(needle)
    || loan.bookTitle.toLocaleLowerCase().includes(needle)
  ));
  const overdue = active.filter((l) => l.overdueDays > 0);
  const closed = (closedList.data?.data ?? []).filter((l) => !found || sameStudent(l));
  const rows = tab === "active" ? active : tab === "overdue" ? overdue : closed;
  const groups = new Map<string, StaffLoan[]>();
  for (const loan of rows) {
    const key = loan.student.id || loan.student.studentNumber;
    groups.set(key, [...(groups.get(key) ?? []), loan]);
  }

  const selectedLoans = selectedStudentKey ? (groups.get(selectedStudentKey) ?? []) : [];
  const selectedStudent = selectedLoans[0]?.student ?? null;
  const actionPending = lostBusy || dialog !== null;

  // Close the student loans modal automatically if no loans remain for that student in the active tab.
  useEffect(() => {
    if (selectedStudentKey && !list.loading && selectedLoans.length === 0) {
      setSelectedStudentKey(null);
    }
  }, [selectedStudentKey, selectedLoans.length, list.loading]);

  const onFound = (student: FoundStudent) => {
    const first = all.find((l) => l.student.studentNumber.toLocaleLowerCase() === student.studentNumber.toLocaleLowerCase());
    setFound(student);
    setTab("active");
    setSelectedStudentKey(first ? first.student.id || first.student.studentNumber : null);
  };

  const onReturned = (r: ReturnResult) => {
    const where =
      r.offeredToReservationId !== null
        ? "The copy was offered to the next student in the queue."
        : r.copyStatus === "AVAILABLE"
          ? "The copy is back on the shelf."
          : r.copyStatus === "MAINTENANCE"
            ? "The copy was sent to maintenance."
            : "The copy was withdrawn.";
    toast.success(`Return recorded. ${where}`);
    void reloadAll();
  };

  return (
    <div className="panel-content">
      <StudentCodeLookup student={found} onFound={onFound} onClear={() => setFound(null)} />
      <div className="toolbar" style={{ marginTop: 0 }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search student, number, copy code or book title…" />
      </div>
      <Tabs<Tab>
        tabs={[
          { key: "active", label: "Active loans", count: active.length },
          { key: "overdue", label: "Overdue", count: overdue.length },
          { key: "closed", label: "Closed", count: closedMeta?.total },
        ]}
        active={tab}
        onChange={(nextTab) => {
          setTab(nextTab);
          setSelectedStudentKey(null);
        }}
        ariaLabel="Loan return status tabs"
        idPrefix="returns-sub"
      />
      {list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="stack">
          {groups.size === 0 ? (
            <p className="card card-pad subtle">
              {found ? `No ${tab} loans for ${found.firstName} ${found.lastName}.` : "No loans here."}
            </p>
          ) : (
            [...groups.entries()].map(([studentKey, loans]) => {
              const student = loans[0].student;
              return (
                <section className="card return-student-card" key={studentKey}>
                  <button
                    type="button"
                    className="card-pad return-student-toggle"
                    aria-haspopup="dialog"
                    onClick={() => setSelectedStudentKey(studentKey)}
                  >
                    <span>
                      <strong className="return-student-name">{student.firstName} {student.lastName}</strong>
                      <span className="subtle return-student-number">{student.studentNumber}</span>
                    </span>
                    <span className="return-student-toggle__meta">
                      <span className="badge badge-neutral">{loans.length} loan{loans.length === 1 ? "" : "s"}</span>
                      <span className="btn btn-secondary btn-sm return-student-view-btn" aria-hidden="true">View</span>
                    </span>
                  </button>
                </section>
              );
            })
          )}
          {tab === "closed" && closedMeta && (
            <Pagination
              page={page}
              totalPages={closedPages}
              from={closedMeta.total === 0 ? 0 : (page - 1) * closedMeta.pageSize + 1}
              to={Math.min(closedMeta.total, page * closedMeta.pageSize)}
              total={closedMeta.total}
              onPrev={() => setPage(Math.max(1, page - 1))}
              onNext={() => setPage(Math.min(closedPages, page + 1))}
              onPageChange={setPage}
            />
          )}
        </div>
      )}

      {selectedStudent && selectedLoans.length > 0 && (
        <Modal
          title={`${selectedStudent.firstName} ${selectedStudent.lastName}`}
          size="data"
          className="return-loans-modal"
          closeBlocked={actionPending}
          onClose={() => {
            if (!actionPending) setSelectedStudentKey(null);
          }}
        >
          <div className="return-modal-subhead">
            <span className="subtle">{selectedStudent.studentNumber}</span>
            <span className="badge badge-neutral">
              {selectedLoans.length} loan{selectedLoans.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="return-modal-list">
            {selectedLoans.map((loan) => {
              const isOverdue = loan.status === "ACTIVE" && loan.overdueDays > 0;
              return (
                <article className="card card-pad return-loan-card" key={loan.id}>
                  <div className="return-loan-card__row">
                    <BookCover
                      src={loan.coverImageUrl ?? null}
                      title={loan.bookTitle}
                      className="return-loan-cover"
                    />
                    <div className="return-loan-card__content">
                      <div className="return-loan-card__head">
                        <strong>{loan.bookTitle}</strong>
                        <StatusBadge
                          status={loan.status}
                          label={
                            loan.status === "ACTIVE"
                              ? isOverdue
                                ? `${loan.overdueDays} day${loan.overdueDays === 1 ? "" : "s"} overdue`
                                : "Active loan"
                              : `${loan.status.toLowerCase()} loan`
                          }
                        />
                      </div>

                      <dl className="return-loan-meta">
                        <div>
                          <dt>Copy code</dt>
                          <dd>{loan.copyBarcode || "—"}</dd>
                        </div>
                        <div>
                          <dt>Borrowed</dt>
                          <dd>{formatDate(loan.borrowedAt)}</dd>
                        </div>
                        <div className={isOverdue ? "is-overdue" : undefined}>
                          <dt>Due</dt>
                          <dd>
                            {formatDate(loan.dueAt)}
                            {isOverdue && (
                              <span className="return-loan-overdue-note">
                                {" "}({loan.overdueDays}d overdue)
                              </span>
                            )}
                          </dd>
                        </div>
                        {loan.status !== "ACTIVE" && (
                          <div>
                            <dt>Returned</dt>
                            <dd>{loan.returnedAt ? formatDate(loan.returnedAt) : "—"}</dd>
                          </div>
                        )}
                      </dl>

                      {loan.status === "ACTIVE" && (
                        <div className="row-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={lostBusy}
                            onClick={() => setDialog({ kind: "return", loan })}
                          >
                            Return
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={lostBusy}
                            onClick={() => setDialog({ kind: "lost", loan })}
                          >
                            Mark lost
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </Modal>
      )}

      {dialog?.kind === "return" && (
        <ReturnConditionForm
          loan={dialog.loan}
          onClose={() => setDialog(null)}
          onDone={onReturned}
        />
      )}

      {dialog?.kind === "lost" && (
        <ConfirmDialog
          title={`Mark ${dialog.loan.bookTitle} lost?`}
          message={`This marks copy ${dialog.loan.copyBarcode} lost and records the lost-book fine for ${dialog.loan.student.firstName} ${dialog.loan.student.lastName}.`}
          details={[
            { label: "Book", value: dialog.loan.bookTitle },
            { label: "Student", value: `${dialog.loan.student.firstName} ${dialog.loan.student.lastName}` },
            { label: "Copy", value: dialog.loan.copyBarcode },
            { label: "Fine", value: "The book's price, or the default lost-book fine" },
          ]}
          variant="destructive"
          confirmLabel="Mark as lost"
          reasonLabel="Notes (confirm you spoke with the student)"
          loading={lostBusy}
          onClose={() => {
            if (!lostBusy) setDialog(null);
          }}
          onConfirm={async (notes) => {
            setLostBusy(true);
            try {
              const fine = await librarianService.markLoanLost(dialog.loan.id, { notes });
              toast.success(`Loan marked lost. A ${formatPeso(fine.amount)} lost-book fine was recorded.`);
              await reloadAll();
            } catch (error) {
              toast.error(describeError(error));
              throw error;
            } finally {
              setLostBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}

export default function ReturnsPage() {
  return (
    <div className="page">
      <PageHero
        title="Returns and loans"
        description="Confirm returns and record the copy condition. Returns are never blocked by overdue, fines or suspension. Overdue never becomes lost by itself."
        compact
      />
      <ReturnsPanel />
    </div>
  );
}
