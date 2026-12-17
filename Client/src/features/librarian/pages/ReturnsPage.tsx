import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, BookOpen, Check, Clock, History, Search, Undo2 } from "lucide-react";
import Button from "@/components/common/Button";
import Alert from "@/components/feedback/Alert";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import Modal from "@/components/ui/Modal";
import Tabs from "@/components/ui/Tabs";
import PageHero from "@/components/layout/PageHero";
import BookCover from "@/features/books/components/BookCover";
import { BookStepTracker, DeadlineCell, type TrackerStep } from "@/features/student/components/BookTracker";
import { useAuth } from "@/hooks/useAuth";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import * as librarianService from "@/services/librarianService";
import type { ReturnResult, StaffLoan } from "@/types";
import StatusBadge from "@/components/data-display/StatusBadge";
import { demoToolsOn } from "@/utils/demoTools";
import { can } from "@/utils/permissions";
import { describeError } from "@/utils/errors";
import { formatDate } from "@/utils/formatDate";
import { formatPeso } from "@/utils/formatCurrency";
import SimulateLoanDialog from "../components/SimulateLoanDialog";
import ReturnConditionForm from "../components/ReturnConditionForm";
import StudentCodeLookup, { type FoundStudent } from "../components/StudentCodeLookup";

const PAGE_SIZE = 15;
type Tab = "active" | "overdue" | "closed";
type Dialog = { kind: "return" | "lost" | "simulate"; loan: StaffLoan } | null;

export function ReturnsPanel({ toolbarHeader }: { toolbarHeader?: ReactNode } = {}) {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("active");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selectedStudentKey, setSelectedStudentKey] = useState<string | null>(null);
  const [lostBusy, setLostBusy] = useState(false);
  // Demo tools: admin-only button, shown while the System settings switch is on (settings are admin-only to read).
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN" && can(user, "SETTINGS_MANAGE");
  const settings = useAsync(() => adminService.listSettings(), [isAdmin], isAdmin);
  const showSimulate = isAdmin && demoToolsOn(settings.data);
  const [searchParams] = useSearchParams();
  const [found, setFound] = useState<FoundStudent | null>(null);
  const [wrongCode, setWrongCode] = useState(false); // a pickup QR was scanned here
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
  // A return QR shows only the loans in it.
  const sameStudent = (loan: StaffLoan) => loan.student.studentNumber.toLocaleLowerCase() === found?.studentNumber.toLocaleLowerCase()
    && (!found?.loanIds || found.loanIds.includes(loan.id));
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

  const loanOf = (student: FoundStudent) =>
    all.find((l) => l.student.studentNumber.toLocaleLowerCase() === student.studentNumber.toLocaleLowerCase());
  // A code scanned before the loans arrived (opened from the camera page) opens the student once they do.
  const openWhenLoaded = useRef<FoundStudent | null>(null);
  const onFound = (student: FoundStudent) => {
    setWrongCode(student.kind === "PICKUP");
    openWhenLoaded.current = null;
    if (student.kind === "PICKUP") { setFound(null); setSelectedStudentKey(null); return; }
    const first = loanOf(student);
    setFound(student);
    setTab("active");
    setSelectedStudentKey(first ? first.student.id || first.student.studentNumber : null);
    if (!activeList.data) openWhenLoaded.current = student;
  };
  useEffect(() => {
    const waiting = openWhenLoaded.current;
    if (!waiting || !activeList.data) return;
    openWhenLoaded.current = null;
    const first = loanOf(waiting);
    if (first) setSelectedStudentKey(first.student.id || first.student.studentNumber);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeList.data]);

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

  const emptyByTab = {
    active: {
      icon: <BookOpen />,
      title: "No active loans",
      text: "Checked-out books will appear here.",
    },
    overdue: {
      icon: <AlertTriangle />,
      title: "Nothing overdue",
      text: "All active loans are currently within their due dates.",
    },
    closed: {
      icon: <History />,
      title: "No closed loans yet",
      text: "Returned and lost loans will appear here.",
    },
  }[tab];

  return (
    <div className="panel-content staff-hub-stack">
      <div className="card staff-hub-toolbar-card">
        {toolbarHeader}
        <StudentCodeLookup student={found} onFound={onFound} initialCode={searchParams.get("code")} onClear={() => { setFound(null); setWrongCode(false); }} />
        <div className="staff-search-field">
          <Search size={16} aria-hidden="true" />
          <SearchInput value={search} onChange={setSearch} placeholder="Search student, number, copy code or book title…" />
        </div>
        <Tabs<Tab>
          variant="pills"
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
      </div>

      {wrongCode ? (
        <Alert kind="warn">This code is for picking up books. Use Books to Release.</Alert>
      ) : list.loading && !list.data ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : groups.size === 0 ? (
        <EmptyState
          icon={emptyByTab.icon}
          title={found ? `No ${tab} loans for ${found.firstName} ${found.lastName}.` : emptyByTab.title}
          text={found ? "Clear the scanned code to view all students." : emptyByTab.text}
        />
      ) : (
        <div className="card staff-white-table-card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Loans</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                  <th scope="col" data-actions="true" className="table-actions-heading">Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...groups.entries()]
                  .sort(([, aLoans], [, bLoans]) => {
                    if (tab === "closed") return 0;
                    const aMin = Math.min(...aLoans.map((l) => (l.dueAt ? new Date(l.dueAt).getTime() : Number.POSITIVE_INFINITY)));
                    const bMin = Math.min(...bLoans.map((l) => (l.dueAt ? new Date(l.dueAt).getTime() : Number.POSITIVE_INFINITY)));
                    return aMin - bMin;
                  })
                  .map(([studentKey, loans]) => {
                    const student = loans[0].student;
                    const overdueCount = loans.filter((l) => l.status === "ACTIVE" && l.overdueDays > 0).length;
                    const nearestLoan = [...loans].sort((a, b) => {
                      const da = a.dueAt ? new Date(a.dueAt).getTime() : Number.POSITIVE_INFINITY;
                      const db = b.dueAt ? new Date(b.dueAt).getTime() : Number.POSITIVE_INFINITY;
                      return da - db;
                    })[0];
                    return (
                      <tr key={studentKey}>
                        <td data-label="Student" data-primary="true">
                          <div className="return-student-cell">
                            <strong className="return-student-name">{student.firstName} {student.lastName}</strong>
                            <span className="subtle return-student-number">{student.studentNumber}</span>
                          </div>
                        </td>
                        <td data-label="Loans">
                          <span className="badge badge-neutral">{loans.length} loan{loans.length === 1 ? "" : "s"}</span>
                        </td>
                        <td data-label="Due" data-nowrap="true">
                          {nearestLoan ? (
                            <DeadlineCell
                              startDate={nearestLoan.borrowedAt}
                              deadlineDate={nearestLoan.dueAt}
                              open={tab !== "closed" && nearestLoan.status === "ACTIVE"}
                              overdueDays={nearestLoan.overdueDays}
                            />
                          ) : <span className="table-empty">—</span>}
                        </td>
                        <td data-label="Status" data-status="true">
                          {overdueCount > 0 ? (
                            <span className="badge badge-danger">{overdueCount} overdue</span>
                          ) : tab === "closed" ? (
                            <span className="badge badge-neutral">Closed</span>
                          ) : (
                            <span className="badge badge-ok">On time</span>
                          )}
                        </td>
                        <td data-label="Actions" data-actions="true">
                          <div className="table-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              aria-haspopup="dialog"
                              aria-label={`View loans for ${student.firstName} ${student.lastName}`}
                              onClick={() => setSelectedStudentKey(studentKey)}
                            >
                              View
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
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

                      <BookStepTracker
                        ariaLabel="Loan progress"
                        steps={([
                          {
                            key: "borrowed",
                            label: "Borrowed",
                            sublabel: formatDate(loan.borrowedAt),
                            icon: Check,
                            state: "done",
                          },
                          {
                            key: "due",
                            label: isOverdue ? "Overdue" : "Due",
                            sublabel: formatDate(loan.dueAt),
                            icon: isOverdue ? AlertTriangle : loan.status === "ACTIVE" ? Clock : Check,
                            state: loan.status === "ACTIVE" ? (isOverdue ? "error" : "current") : "done",
                          },
                          {
                            key: "final",
                            label: loan.status === "LOST" ? "Lost" : "Returned",
                            sublabel: loan.returnedAt ? formatDate(loan.returnedAt) : null,
                            icon: loan.status === "LOST" ? AlertTriangle : loan.status === "RETURNED" ? Check : Undo2,
                            state: loan.status === "RETURNED" ? "done" : loan.status === "LOST" ? "error" : "pending",
                          },
                        ] as TrackerStep[])}
                      />

                      {loan.status === "ACTIVE" && (
                        <div className="table-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={lostBusy}
                            onClick={() => setDialog({ kind: "return", loan })}
                          >
                            Return
                          </Button>
                          <Button
                            variant="danger-outline"
                            size="sm"
                            disabled={lostBusy}
                            onClick={() => setDialog({ kind: "lost", loan })}
                          >
                            Mark lost
                          </Button>
                          {showSimulate && (
                            <Button variant="ghost" size="sm" disabled={lostBusy} onClick={() => setDialog({ kind: "simulate", loan })}>
                              Simulate
                            </Button>
                          )}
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

      {dialog?.kind === "simulate" && (
        <SimulateLoanDialog loan={dialog.loan} onClose={() => setDialog(null)} onDone={() => void reloadAll()} />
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
