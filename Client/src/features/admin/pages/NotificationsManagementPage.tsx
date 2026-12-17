import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck,
  Info,
  Megaphone,
  Plus,
  Receipt,
  Search,
  UserCog,
  Users,
} from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import CustomSelect from "@/components/forms/CustomSelect";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import { InputField, SelectField, TextareaField } from "@/components/forms/FormField";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import Pagination from "@/components/data-display/Pagination";
import SearchInput from "@/components/forms/SearchInput";
import PageHero from "@/components/layout/PageHero";
import { useAsync } from "@/hooks/useAsync";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { AdminNotificationRow, BroadcastAudience } from "@/services/adminService";
import { NOTIFICATION_TYPES, type NotificationType } from "@/types";
import { TIME_ZONE } from "@/utils/constants";
import { describeError } from "@/utils/errors";
import { formatDateTime } from "@/utils/formatDate";

const PAGE_SIZE = 20;
const TITLE_MAX = 200;
const MESSAGE_MAX = 2000;

const AUDIENCES: { value: BroadcastAudience; label: string }[] = [
  { value: "ALL_STUDENTS", label: "All students" },
  { value: "ALL_STAFF", label: "All staff" },
  { value: "EVERYONE", label: "Everyone" },
];

const TYPE_LABELS: Record<NotificationType, string> = {
  EMAIL_VERIFICATION_REQUIRED: "Verify email",
  EMAIL_VERIFIED: "Email verified",
  COR_SUBMITTED: "COR submitted",
  COR_APPROVED: "COR approved",
  COR_REJECTED: "COR rejected",
  BORROW_REQUEST_APPROVED: "Request approved",
  BORROW_REQUEST_REJECTED: "Request rejected",
  HANDOVER_REJECTED: "Handover rejected",
  PICKUP_REMINDER: "Pickup reminder",
  BORROW_REQUEST_EXPIRED: "Request expired",
  BORROW_REQUEST_CANCELLED: "Request cancelled",
  RESERVATION_CONFIRMED: "Reservation confirmed",
  RESERVATION_OFFERED: "Reservation offered",
  RESERVATION_REMINDER: "Reservation reminder",
  RESERVATION_EXPIRED: "Reservation expired",
  RESERVATION_SKIPPED: "Reservation skipped",
  LOAN_ISSUED: "Loan issued",
  DUE_SOON: "Due soon",
  LOAN_OVERDUE: "Loan overdue",
  OVERDUE_RESTRICTION: "Overdue restriction",
  LOAN_RETURNED: "Book returned",
  RENEWAL_APPROVED: "Renewal approved",
  RENEWAL_REJECTED: "Renewal rejected",
  FINE_RECORDED: "Fine recorded",
  FINE_ASSESSED: "Fine assessed",
  FINE_PAYMENT_RECORDED: "Payment recorded",
  FINE_WAIVED: "Fine waived",
  ACCOUNT_SUSPENDED: "Account suspended",
  ACCOUNT_REACTIVATED: "Account reactivated",
  LIBRARIAN_APPLICATION_SUBMITTED: "Librarian application",
  LIBRARIAN_APPLICATION_APPROVED: "Librarian application approved",
  LIBRARIAN_APPLICATION_REJECTED: "Librarian application rejected",
  GENERAL: "General notice",
};

const MINUTE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function readableType(type: string): string {
  if (type in TYPE_LABELS) return TYPE_LABELS[type as NotificationType];
  const words = type.replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Notification";
}

function typeToneClass(type: string): string {
  if (/(REJECTED|OVERDUE|SUSPENDED|EXPIRED|RESTRICTION|CANCELLED)/.test(type)) return "badge-danger";
  if (/(REMINDER|DUE_SOON|FINE_RECORDED|FINE_ASSESSED|SUBMITTED|SKIPPED)/.test(type)) return "badge-warn";
  if (/(APPROVED|VERIFIED|ISSUED|RETURNED|PAYMENT_RECORDED|WAIVED|REACTIVATED|CONFIRMED|OFFERED)/.test(type)) return "badge-ok";
  return "badge-neutral";
}

function NotificationTypeIcon({ type }: { type: string }) {
  const props = { size: 15, strokeWidth: 2, "aria-hidden": true as const };
  if (type === "GENERAL") return <Megaphone {...props} />;
  if (type.startsWith("COR_")) return <FileCheck {...props} />;
  if (type.startsWith("FINE_")) return <Receipt {...props} />;
  if (type.startsWith("RESERVATION_")) return <CalendarClock {...props} />;
  if (type.includes("OVERDUE") || type.includes("SUSPENDED")) return <AlertTriangle {...props} />;
  if (type.startsWith("ACCOUNT_") || type.startsWith("EMAIL_")) return <UserCog {...props} />;
  if (type.startsWith("BORROW_REQUEST_") || type.includes("HANDOVER") || type.includes("PICKUP")) return <ClipboardCheck {...props} />;
  if (type.startsWith("LOAN_") || type.startsWith("RENEWAL_") || type === "DUE_SOON") return <BookOpen {...props} />;
  return <Bell {...props} />;
}

interface GroupedNotification {
  id: string;
  primary: AdminNotificationRow;
  entries: AdminNotificationRow[];
  count: number;
  readCount: number;
}

function manilaMinuteKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return MINUTE_FMT.format(d);
}

function groupNotifications(rows: AdminNotificationRow[]): GroupedNotification[] {
  const groups: GroupedNotification[] = [];
  const byKey = new Map<string, GroupedNotification>();

  for (const row of rows) {
    const key = [
      row.type,
      row.title.trim(),
      row.message.trim(),
      manilaMinuteKey(row.createdAt),
    ].join("|");

    const existing = byKey.get(key);
    if (existing) {
      existing.entries.push(row);
      existing.count += 1;
      if (row.readAt) existing.readCount += 1;
    } else {
      const group: GroupedNotification = {
        id: row.id,
        primary: row,
        entries: [row],
        count: 1,
        readCount: row.readAt ? 1 : 0,
      };
      byKey.set(key, group);
      groups.push(group);
    }
  }

  return groups;
}

export default function NotificationsManagementPage() {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"" | NotificationType>("");
  const [page, setPage] = useState(1);

  const [composeOpen, setComposeOpen] = useState(false);
  const [form, setForm] = useState({ audience: "ALL_STUDENTS" as BroadcastAudience, title: "", message: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<GroupedNotification | null>(null);

  const list = useAsync(
    () => adminService.listAllNotifications({
      search: search || undefined,
      type: typeFilter || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [search, typeFilter, page],
  );

  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;
  const groupedRows = useMemo(() => groupNotifications(list.data?.data ?? []), [list.data]);

  const resetCompose = () => {
    setForm({ audience: "ALL_STUDENTS", title: "", message: "" });
    setError(null);
    setConfirming(false);
  };

  const openCompose = () => {
    resetCompose();
    setComposeOpen(true);
  };

  const closeCompose = () => {
    if (busy) return;
    setComposeOpen(false);
    setError(null);
  };

  const canSubmit = Boolean(form.title.trim()) && Boolean(form.message.trim())
    && form.title.trim().length <= TITLE_MAX
    && form.message.trim().length <= MESSAGE_MAX
    && !busy;

  const send = () => {
    if (canSubmit) setConfirming(true);
  };

  const sendNotice = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await adminService.broadcastNotification(form);
      toast.success(`Notice sent to ${res.recipients === 1 ? "1 recipient" : `${res.recipients} recipients`}.`);
      setConfirming(false);
      setComposeOpen(false);
      resetCompose();
      setPage(1);
      await list.reload();
    } catch (e) {
      const msg = describeError(e);
      setError(msg);
      toast.error(msg);
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<GroupedNotification>[] = [
    {
      key: "createdAt",
      header: "Sent",
      className: "notif-sent-cell",
      render: (g) => <span className="notif-sent">{formatDateTime(g.primary.createdAt)}</span>,
    },
    {
      key: "notification",
      header: "Notification",
      mobilePrimary: true,
      render: (g) => (
        <div className="notif-content">
          <span className="notif-content__icon">
            <NotificationTypeIcon type={g.primary.type} />
          </span>
          <div className="notif-content__body">
            <div className="notif-content__head">
              <strong className="notif-content__title">{g.primary.title}</strong>
              <span className={`badge ${typeToneClass(g.primary.type)} notif-type-badge`}>
                {readableType(g.primary.type)}
              </span>
            </div>
            <p className="subtle notif-content__message">{g.primary.message}</p>
          </div>
        </div>
      ),
    },
    {
      key: "recipients",
      header: "Recipients",
      render: (g) => (
        <span className="notif-recipients">
          {g.count > 1 ? (
            <>
              <Users size={14} aria-hidden="true" />
              <span>{g.count.toLocaleString()} recipients</span>
            </>
          ) : (
            g.primary.recipientName
          )}
        </span>
      ),
    },
    {
      key: "readAt",
      header: "Read",
      render: (g) => g.count > 1 ? (
        <span className="notif-read-count">
          {g.readCount} of {g.count} read
        </span>
      ) : (
        <span className={`badge ${g.primary.readAt ? "badge-ok" : "badge-neutral"}`}>
          {g.primary.readAt ? "Read" : "Unread"}
        </span>
      ),
    },
  ];

  const audienceLabel = AUDIENCES.find((a) => a.value === form.audience)?.label ?? form.audience;

  return (
    <div className="page staff-hub-page">
      <PageHero
        title="Notifications"
        description="Review sent notifications and broadcast in-app notices to students or staff."
        actions={
          <Button onClick={openCompose}>
            <Plus size={16} aria-hidden="true" />
            <span>New notice</span>
          </Button>
        }
        compact
      />

      <div className="staff-hub-stack">
        <div className="card staff-hub-toolbar-card">
          <div className="notif-toolbar-row">
            <div className="staff-search-field">
              <Search size={16} aria-hidden="true" />
              <SearchInput
                value={search}
                onChange={(v) => { setSearch(v); setPage(1); }}
                placeholder="Search title, message or recipient…"
              />
            </div>
            <CustomSelect
              className="notif-type-select"
              ariaLabel="Notification type"
              value={typeFilter}
              onChange={(next) => { setTypeFilter(next as "" | NotificationType); setPage(1); }}
            >
              <option value="">All types</option>
              {NOTIFICATION_TYPES.map((type) => (
                <option key={type} value={type}>{readableType(type)}</option>
              ))}
            </CustomSelect>
          </div>
        </div>

        {list.loading && !list.data ? (
          <LoadingState rows={4} />
        ) : list.error ? (
          <ErrorState message={list.error} onRetry={() => void list.reload()} />
        ) : groupedRows.length === 0 ? (
          <EmptyState
            icon={<Bell />}
            title={search || typeFilter ? "No matching notifications" : "No notifications yet"}
            text={search || typeFilter
              ? "Try a different search term or type filter."
              : "System alerts and broadcast notices will appear here once sent."}
          />
        ) : (
          <div className="card staff-white-table-card notif-table-card">
            <DataTable
              columns={columns}
              rows={groupedRows}
              rowKey={(g) => g.id}
              onRowClick={(g) => setSelectedGroup(g)}
              empty="No notifications."
              pageSize={100}
            />
            {meta && (
              <Pagination
                page={meta.page}
                totalPages={totalPages}
                from={meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1}
                to={Math.min(meta.total, meta.page * meta.pageSize)}
                total={meta.total}
                onPrev={() => setPage(Math.max(1, page - 1))}
                onNext={() => setPage(Math.min(totalPages, page + 1))}
                onPageChange={setPage}
              />
            )}
          </div>
        )}
      </div>

      {/* Compose New Notice Modal */}
      {composeOpen && (
        <Modal
          title="New notice"
          subtitle="Send an in-app broadcast notice."
          size="md"
          closeBlocked={busy}
          onClose={closeCompose}
          footer={
            <>
              <Button variant="ghost" onClick={closeCompose} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={send} disabled={!canSubmit} loading={busy}>
                Send notice
              </Button>
            </>
          }
        >
          <div className="notif-compose">
            <p className="staff-info-note">
              <Info size={14} aria-hidden="true" />
              <span>Shows in the notification bell. No email is sent.</span>
            </p>

            <SelectField
              label="Audience"
              value={form.audience}
              disabled={busy}
              onChange={(e) => setForm({ ...form, audience: e.target.value as BroadcastAudience })}
            >
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>{a.label}</option>
              ))}
            </SelectField>

            <div className="notif-field-with-count">
              <InputField
                label="Title"
                value={form.title}
                maxLength={TITLE_MAX}
                disabled={busy}
                placeholder="e.g. Library hours this Friday"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
              />
              <span className="subtle notif-char-count">{form.title.length} / {TITLE_MAX}</span>
            </div>

            <div className="notif-field-with-count">
              <TextareaField
                label="Message"
                value={form.message}
                maxLength={MESSAGE_MAX}
                disabled={busy}
                placeholder="Write a concise update for recipients…"
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                required
              />
              <span className="subtle notif-char-count">{form.message.length} / {MESSAGE_MAX}</span>
            </div>

            <div className="notif-bell-preview" aria-label="Notification bell preview">
              <div className="notif-bell-preview__label">
                <Bell size={13} aria-hidden="true" />
                <span>Bell preview · {audienceLabel}</span>
              </div>
              <div className="notif-bell-preview__card">
                <span className="notif-bell-preview__dot" aria-hidden="true" />
                <div className="notif-bell-preview__body">
                  <div className="notif-bell-preview__top">
                    <strong>{form.title.trim() || "Your notice title"}</strong>
                    <span className="subtle">Just now</span>
                  </div>
                  <p className="subtle">{form.message.trim() || "Your message will appear here in the recipient's notification bell."}</p>
                </div>
              </div>
            </div>

            {error && <Alert kind="error">{error}</Alert>}
          </div>
        </Modal>
      )}

      {/* Confirm Send Notice */}
      {confirming && (
        <ConfirmDialog
          title={`Send notice to ${audienceLabel}?`}
          message={`This will send "${form.title.trim()}" to ${audienceLabel.toLowerCase()}.`}
          details={[
            { label: "Audience", value: audienceLabel },
            { label: "Notice title", value: form.title.trim() },
          ]}
          confirmLabel="Send notice"
          loading={busy}
          onClose={() => setConfirming(false)}
          onConfirm={sendNotice}
        />
      )}

      {/* Recipients & Read Status Modal */}
      {selectedGroup && (
        <Modal
          title={selectedGroup.primary.title}
          subtitle={`${readableType(selectedGroup.primary.type)} · ${formatDateTime(selectedGroup.primary.createdAt)}`}
          size="md"
          onClose={() => setSelectedGroup(null)}
          footer={
            <Button variant="ghost" onClick={() => setSelectedGroup(null)}>
              Close
            </Button>
          }
        >
          <div className="notif-detail-modal">
            <div className="notif-detail-modal__message">
              <span className={`badge ${typeToneClass(selectedGroup.primary.type)}`}>
                {readableType(selectedGroup.primary.type)}
              </span>
              <p>{selectedGroup.primary.message}</p>
            </div>

            <div className="notif-detail-modal__section">
              <div className="notif-detail-modal__head">
                <strong>
                  {selectedGroup.count === 1 ? "Recipient" : `Recipients (${selectedGroup.count})`}
                </strong>
                <span className="subtle">
                  {selectedGroup.readCount} of {selectedGroup.count} read
                </span>
              </div>
              <ul className="notif-recipient-list">
                {selectedGroup.entries.map((entry) => (
                  <li key={entry.id} className="notif-recipient-item">
                    <span className="notif-recipient-item__name">{entry.recipientName}</span>
                    {entry.readAt ? (
                      <span className="notif-recipient-item__status is-read">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>Read {formatDateTime(entry.readAt)}</span>
                      </span>
                    ) : (
                      <span className="notif-recipient-item__status is-unread">
                        <Clock size={14} aria-hidden="true" />
                        <span>Unread</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
