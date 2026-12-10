import { useRef, useState } from "react";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Pagination from "@/components/data-display/Pagination";
import PageHero from "@/components/layout/PageHero";
import Tabs from "@/components/ui/Tabs";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import { useNotifications } from "@/hooks/useNotifications";
import { useToast } from "@/hooks/useToast";
import * as notificationsService from "@/services/notificationsService";
import { describeError } from "@/utils/errors";
import NotificationList from "../components/NotificationList";

const PAGE_SIZE = 10;

// Shared by Student, Librarian and Admin. The backend creates notifications; this page only reads and marks them.
export default function NotificationsPage() {
  const { user, accountTypes, activeRole } = useAuth();
  const view = notificationsService.notificationView(accountTypes, activeRole);
  const { unreadCount: unreadRaw, refresh } = useNotifications();
  const unreadCount = unreadRaw ?? 0;
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [markingAll, setMarkingAll] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const busyIdsRef = useRef(new Set<string>());
  const markingAllRef = useRef(false);
  const list = useAsync(
    () => notificationsService.listNotifications({ page, pageSize: PAGE_SIZE, unreadOnly, view }),
    [page, unreadOnly, view],
  );

  if (!user) return null;

  const read = async (id: string) => {
    if (busyIdsRef.current.has(id) || markingAllRef.current) return;
    busyIdsRef.current.add(id);
    setBusyIds(new Set(busyIdsRef.current));
    try {
      await notificationsService.markRead(id);
      await Promise.all([list.reload(), refresh()]);
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      busyIdsRef.current.delete(id);
      setBusyIds(new Set(busyIdsRef.current));
    }
  };

  const readAll = async () => {
    if (markingAllRef.current) return;
    markingAllRef.current = true;
    setMarkingAll(true);
    try {
      await notificationsService.markAllRead(view);
      await Promise.all([list.reload(), refresh()]);
    } catch (e) {
      toast.error(describeError(e));
      throw e;
    } finally {
      markingAllRef.current = false;
      setMarkingAll(false);
    }
  };

  const meta = list.data?.meta;
  const totalPages = meta ? Math.max(1, Math.ceil(meta.total / meta.pageSize)) : 1;

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <PageHero
        title="Notifications"
        description="Updates about your borrowing requests, loans, reservations, and account."
        compact
      />
      <div className="notifications-toolbar">
        <Tabs<"all" | "unread">
          variant="pills"
          ariaLabel="Filter notifications"
          tabs={[
            { key: "all", label: "All" },
            { key: "unread", label: `Unread (${unreadCount})` },
          ]}
          active={unreadOnly ? "unread" : "all"}
          onChange={(next) => {
            setUnreadOnly(next === "unread");
            setPage(1);
          }}
        />
        {unreadCount > 0 && (
          <Button size="sm" disabled={markingAll || busyIds.size > 0} onClick={() => setConfirmAll(true)}>
            Mark all read
          </Button>
        )}
      </div>
      {list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <>
          <NotificationList items={list.data?.data ?? []} role={user.role} onRead={(id) => void read(id)} busyIds={busyIds} />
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
          {confirmAll && (
            <ConfirmDialog
              title="Mark all notifications read?"
              message={`All ${unreadCount} unread notifications will be marked as read.`}
              details={[{ label: "Unread notifications", value: unreadCount }]}
              confirmLabel="Mark all read"
              onClose={() => setConfirmAll(false)}
              onConfirm={readAll}
            />
          )}
        </>
      )}
    </div>
  );
}