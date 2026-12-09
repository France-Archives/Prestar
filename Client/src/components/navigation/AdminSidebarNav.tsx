import { useEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ClipboardCheck,
  ArrowLeftRight,
  Banknote,
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  FileCheck,
  History,
  Hourglass,
  LayoutDashboard,
  Layers,
  Library,
  MapPin,
  PackageCheck,
  PenLine,
  Receipt,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Tags,
  TriangleAlert,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import { prefetchRoute } from "@/app/router";
import { useAsync } from "@/hooks/useAsync";
import * as reportsService from "@/services/reportsService";
import type { SessionUser } from "@/types";
import { can, type Capability } from "@/utils/permissions";

const S = ROUTES.student;
const T = ROUTES.staff;
const A = ROUTES.admin;

export interface AdminNavSubItem {
  id: string;
  /** Needed to see this item; matches the guard on the page it opens. */
  cap: Capability;
  label: string;
  to: string;
  icon: LucideIcon;
  match: (pathname: string, tab: string | null) => boolean;
  badgeKey?:
    | "pendingRequests"
    | "booksToRelease"
    | "overdueLoans"
    | "waitingReservations"
    | "pendingCor"
    | "studentActiveLoans"
    | "studentPickupWaiting";
}

export interface AdminNavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  items: AdminNavSubItem[];
}

const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: "circulation",
    label: "Circulation",
    icon: RefreshCw,
    items: [
      { id: "circ-overview", cap: "REPORTS_VIEW", label: "Overview", to: A.circulation, icon: LayoutDashboard, match: (p) => p === A.circulation },
      { id: "circ-requests", cap: "CIRCULATION", label: "Requests", to: T.requests, icon: ClipboardList, badgeKey: "pendingRequests", match: (p, tab) => p === T.requests && tab !== "release" },
      { id: "circ-release", cap: "CIRCULATION", label: "Ready for pickup", to: `${T.requests}?tab=release`, icon: PackageCheck, badgeKey: "booksToRelease", match: (p, tab) => (p === T.requests && tab === "release") || p.startsWith("/staff/handover/") },
      { id: "circ-returns", cap: "CIRCULATION", label: "Loans and returns", to: T.returns, icon: ArrowLeftRight, badgeKey: "overdueLoans", match: (p, tab) => p === T.returns && tab !== "extensions" && tab !== "waiting" },
      { id: "circ-renewals", cap: "CIRCULATION", label: "Renewals", to: `${T.returns}?tab=extensions`, icon: RefreshCw, match: (p, tab) => p === T.returns && tab === "extensions" },
      { id: "circ-waiting", cap: "CIRCULATION", label: "Waiting list", to: `${T.returns}?tab=waiting`, icon: Hourglass, badgeKey: "waitingReservations", match: (p, tab) => p === T.returns && tab === "waiting" },
    ],
  },
  {
    id: "fines",
    label: "Fines and payments",
    icon: Wallet,
    items: [
      { id: "fines-list", cap: "FINE_MANAGE", label: "Fines", to: T.fines, icon: Receipt, match: (p, tab) => (p === T.fines || p === A.fines) && tab !== "payments" },
      { id: "fines-pay", cap: "FINE_MANAGE", label: "Record payment", to: `${T.fines}?tab=payments`, icon: Banknote, match: (p, tab) => (p === T.fines && tab === "payments") || p === T.payments || p === A.payments },
    ],
  },
  {
    id: "books",
    label: "Books",
    icon: BookOpen,
    items: [
      { id: "books-all", cap: "STAFF_AREA", label: "All books", to: T.books, icon: Library, match: (p, tab) => ((p === T.books || p === A.books) && (!tab || tab === "books" || tab === "archived")) || p.startsWith("/staff/books/") },
      { id: "books-categories", cap: "STAFF_AREA", label: "Categories", to: `${T.books}?tab=categories`, icon: Tags, match: (p, tab) => (p === T.books && tab === "categories") || p === T.categories },
      { id: "books-authors", cap: "STAFF_AREA", label: "Authors", to: `${T.books}?tab=authors`, icon: PenLine, match: (p, tab) => (p === T.books && tab === "authors") || p === T.authors },
      { id: "books-shelves", cap: "SHELF_MANAGE", label: "Shelf locations", to: `${T.books}?tab=shelves`, icon: MapPin, match: (p, tab) => (p === T.books && tab === "shelves") || p === T.shelfLocator },
      { id: "books-shelf-list", cap: "SHELF_MANAGE", label: "Shelves", to: `${T.books}?tab=shelf-list`, icon: Layers, match: (p, tab) => p === T.books && tab === "shelf-list" },
      { id: "books-maintenance", cap: "CATALOG_MANAGE", label: "Damaged and lost", to: `${T.books}?tab=maintenance`, icon: TriangleAlert, match: (p, tab) => (p === T.books && tab === "maintenance") || p === T.maintenance },
    ],
  },
  {
    id: "people",
    label: "People",
    icon: Users,
    items: [
      { id: "people-users", cap: "USER_MANAGE", label: "Users", to: A.users, icon: Users, match: (p) => p === A.users || p.startsWith(`${A.users}/`) },
      { id: "people-cor", cap: "COR_REVIEW", label: "Registration review", to: T.corReview, icon: FileCheck, badgeKey: "pendingCor", match: (p) => p === T.corReview || p === A.cor },
      { id: "people-librarians", cap: "MANAGE_LIBRARIANS", label: "Librarians", to: A.librarians, icon: UserCheck, match: (p) => p === A.librarians },
      { id: "people-librarian-applications", cap: "MANAGE_LIBRARIANS", label: "Librarian applications", to: A.librarianApplications, icon: ClipboardCheck, match: (p) => p === A.librarianApplications },
      { id: "people-create-admin", cap: "USER_MANAGE", label: "Create admin", to: A.createAdmin, icon: UserPlus, match: (p) => p === A.createAdmin },
      { id: "people-roles", cap: "ROLE_MANAGE", label: "Roles", to: A.roles, icon: Shield, match: (p) => p === A.roles },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: BarChart3,
    items: [
      { id: "reports-main", cap: "REPORTS_VIEW", label: "Reports", to: A.reports, icon: BarChart3, match: (p) => p === A.reports },
      { id: "reports-audit", cap: "AUDIT_VIEW", label: "Audit logs", to: A.auditLogs, icon: ScrollText, match: (p) => p === A.auditLogs },
    ],
  },
  {
    id: "system",
    label: "System",
    icon: Settings,
    items: [
      { id: "sys-terms", cap: "TERM_MANAGE", label: "Academic terms", to: A.terms, icon: CalendarDays, match: (p) => p === A.terms },
      { id: "sys-settings", cap: "SETTINGS_MANAGE", label: "Settings", to: A.settings, icon: SlidersHorizontal, match: (p) => p === A.settings },
      { id: "sys-notifications", cap: "NOTIFY_BROADCAST", label: "Notifications", to: A.notifications, icon: Bell, match: (p) => p === A.notifications },
    ],
  },
];

const LIBRARIAN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: "circulation",
    label: "Circulation",
    icon: RefreshCw,
    items: [
      { id: "circ-requests", cap: "CIRCULATION", label: "Requests", to: T.requests, icon: ClipboardList, badgeKey: "pendingRequests", match: (p, tab) => p === T.requests && tab !== "release" },
      { id: "circ-release", cap: "CIRCULATION", label: "Ready for pickup", to: `${T.requests}?tab=release`, icon: PackageCheck, badgeKey: "booksToRelease", match: (p, tab) => (p === T.requests && tab === "release") || p.startsWith("/staff/handover/") },
      { id: "circ-returns", cap: "CIRCULATION", label: "Loans and returns", to: T.returns, icon: ArrowLeftRight, badgeKey: "overdueLoans", match: (p, tab) => p === T.returns && tab !== "extensions" && tab !== "waiting" },
      { id: "circ-renewals", cap: "CIRCULATION", label: "Renewals", to: `${T.returns}?tab=extensions`, icon: RefreshCw, match: (p, tab) => p === T.returns && tab === "extensions" },
      { id: "circ-waiting", cap: "CIRCULATION", label: "Waiting list", to: `${T.returns}?tab=waiting`, icon: Hourglass, badgeKey: "waitingReservations", match: (p, tab) => p === T.returns && tab === "waiting" },
    ],
  },
  {
    id: "fines",
    label: "Fines and payments",
    icon: Wallet,
    items: [
      { id: "fines-list", cap: "FINE_MANAGE", label: "Fines", to: T.fines, icon: Receipt, match: (p, tab) => p === T.fines && tab !== "payments" },
      { id: "fines-pay", cap: "FINE_MANAGE", label: "Record payment", to: `${T.fines}?tab=payments`, icon: Banknote, match: (p, tab) => (p === T.fines && tab === "payments") || p === T.payments },
    ],
  },
  {
    id: "books",
    label: "Books",
    icon: BookOpen,
    items: [
      { id: "books-all", cap: "STAFF_AREA", label: "All books", to: T.books, icon: Library, match: (p, tab) => (p === T.books && (!tab || tab === "books" || tab === "archived")) || p.startsWith("/staff/books/") },
      { id: "books-categories", cap: "STAFF_AREA", label: "Categories", to: `${T.books}?tab=categories`, icon: Tags, match: (p, tab) => (p === T.books && tab === "categories") || p === T.categories },
      { id: "books-authors", cap: "STAFF_AREA", label: "Authors", to: `${T.books}?tab=authors`, icon: PenLine, match: (p, tab) => (p === T.books && tab === "authors") || p === T.authors },
      { id: "books-shelves", cap: "SHELF_MANAGE", label: "Shelf locations", to: `${T.books}?tab=shelves`, icon: MapPin, match: (p, tab) => (p === T.books && tab === "shelves") || p === T.shelfLocator },
      { id: "books-shelf-list", cap: "SHELF_MANAGE", label: "Shelves", to: `${T.books}?tab=shelf-list`, icon: Layers, match: (p, tab) => p === T.books && tab === "shelf-list" },
      { id: "books-maintenance", cap: "CATALOG_MANAGE", label: "Damaged and lost", to: `${T.books}?tab=maintenance`, icon: TriangleAlert, match: (p, tab) => (p === T.books && tab === "maintenance") || p === T.maintenance },
    ],
  },
];

const STUDENT_MY_BOOKS_GROUP: AdminNavGroup = {
  id: "my-books",
  label: "My books",
  icon: BookMarked,
  items: [
    { id: "stu-loans", cap: "STUDENT_AREA", label: "Active loans", to: S.borrowings, icon: BookOpen, badgeKey: "studentActiveLoans", match: (p, tab) => p === S.borrowings && (!tab || tab === "loans") },
    { id: "stu-requests", cap: "STUDENT_AREA", label: "Requests", to: `${S.borrowings}?tab=requests`, icon: ClipboardList, badgeKey: "studentPickupWaiting", match: (p, tab) => (p === S.borrowings && tab === "requests") || p === S.requests },
    { id: "stu-waiting", cap: "STUDENT_AREA", label: "Waiting list", to: `${S.borrowings}?tab=waiting`, icon: Hourglass, match: (p, tab) => (p === S.borrowings && tab === "waiting") || p === S.reservations },
    { id: "stu-renewals", cap: "STUDENT_AREA", label: "Renewals", to: `${S.borrowings}?tab=renewals`, icon: RefreshCw, match: (p, tab) => (p === S.borrowings && tab === "renewals") || p === S.renewals },
    { id: "stu-history", cap: "STUDENT_AREA", label: "History", to: `${S.borrowings}?tab=history`, icon: History, match: (p, tab) => (p === S.borrowings && tab === "history") || p === S.history },
  ],
};

interface FlyoutState {
  groupId: string;
  top: number;
  left: number;
}

interface AdminSidebarNavProps {
  user: SessionUser;
  collapsed: boolean;
  isDesktop: boolean;
  onCloseDrawer: () => void;
  unpaidPenaltyCount?: number;
  tipHandlers: (label: string, to?: string) => {
    onMouseEnter: (e: MouseEvent<HTMLElement>) => void;
    onFocus: (e: FocusEvent<HTMLElement>) => void;
    onMouseLeave: () => void;
    onBlur: () => void;
  };
}

export default function AdminSidebarNav({
  user,
  collapsed,
  isDesktop,
  onCloseDrawer,
  unpaidPenaltyCount = 0,
  tipHandlers,
}: AdminSidebarNavProps) {
  const location = useLocation();
  const tab = new URLSearchParams(location.search).get("tab");
  const isRail = collapsed && isDesktop;
  const isAdmin = user.role === "ADMIN";
  const isStudent = user.role === "STUDENT";
  const allGroups = isAdmin ? ADMIN_NAV_GROUPS : isStudent ? [STUDENT_MY_BOOKS_GROUP] : LIBRARIAN_NAV_GROUPS;
  const navGroups = useMemo(
    () => allGroups.map((g) => ({ ...g, items: g.items.filter((i) => can(user, i.cap)) })).filter((g) => g.items.length > 0),
    [allGroups, user],
  );
  const dashboardRoute = isAdmin ? A.dashboard : isStudent ? S.dashboard : T.dashboard;
  const showLibrarianCor = !isAdmin && !isStudent && can(user, "COR_REVIEW");

  const analytics = useAsync(() => reportsService.getStaffDashboardAnalytics(), [], !isStudent);
  const studentDash = useAsync(() => reportsService.getStudentDashboard(), [user.id], isStudent);
  const queues = analytics.data?.queues;
  const studentActiveLoans = studentDash.data?.activeLoans.length ?? 0;
  const studentPickupWaiting = studentDash.data?.pickupWaiting.length ?? 0;
  const studentCorNeedsAttention = Boolean(studentDash.data && studentDash.data.cor.status !== "APPROVED");

  const activeGroupId = useMemo(() => {
    for (const group of navGroups) {
      if (group.items.some((item) => item.match(location.pathname, tab))) {
        return group.id;
      }
    }
    return null;
  }, [navGroups, location.pathname, tab]);

  const [openGroupId, setOpenGroupId] = useState<string | null>(() => activeGroupId);
  const [flyout, setFlyout] = useState<FlyoutState | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setOpenGroupId(activeGroupId);
  }, [activeGroupId]);

  useEffect(() => {
    if (!isRail) setFlyout(null);
  }, [isRail, location.pathname, location.search]);

  useEffect(() => {
    if (!flyout) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFlyout(null);
    };
    const onPointerDown = (e: globalThis.MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(".app-sidebar-flyout") && !target?.closest(".app-nav-group-trigger")) {
        setFlyout(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [flyout]);

  const cancelFlyoutClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleFlyoutClose = () => {
    cancelFlyoutClose();
    closeTimerRef.current = window.setTimeout(() => setFlyout(null), 160);
  };

  const openFlyoutFor = (groupId: string, el: HTMLElement) => {
    if (!isRail) return;
    cancelFlyoutClose();
    const r = el.getBoundingClientRect();
    const approxHeight = 240;
    const clampedTop = Math.max(12, Math.min(window.innerHeight - approxHeight, r.top));
    setFlyout({ groupId, top: clampedTop, left: r.right + 10 });
  };

  const itemBadge = (item: AdminNavSubItem): number => {
    if (!item.badgeKey) return 0;
    if (item.badgeKey === "studentActiveLoans") return studentActiveLoans;
    if (item.badgeKey === "studentPickupWaiting") return studentPickupWaiting;
    if (!queues) return 0;
    return Math.max(0, queues[item.badgeKey] ?? 0);
  };

  const groupBadge = (group: AdminNavGroup): number => {
    if (group.id === "my-books") {
      return Math.max(0, studentActiveLoans + studentPickupWaiting);
    }
    if (!queues) return 0;
    if (group.id === "circulation") {
      return Math.max(0, queues.pendingRequests + queues.booksToRelease + queues.overdueLoans);
    }
    if (group.id === "people") {
      return Math.max(0, queues.pendingCor);
    }
    return 0;
  };

  const handleLinkClick = () => {
    setFlyout(null);
    if (!isDesktop) onCloseDrawer();
  };

  const isDashboardActive = location.pathname === dashboardRoute;
  const isFindBooksActive = location.pathname === S.books || location.pathname.startsWith(`${S.books}/`);
  const isStudentCorActive = location.pathname === S.cor || location.pathname === S.uploadCor;
  const isStudentFinesActive = location.pathname === S.penalties;
  const isCorActive = location.pathname === T.corReview;
  const pendingCorCount = Math.max(0, queues?.pendingCor ?? 0);
  const flyoutGroup = flyout ? navGroups.find((g) => g.id === flyout.groupId) ?? null : null;

  return (
    <div className="admin-sidebar-tree">
      {/* Dashboard (single) */}
      <Link
        to={dashboardRoute}
        aria-label={isRail ? "Dashboard" : undefined}
        className={`app-nav-item admin-nav-top-item${isDashboardActive ? " is-active" : ""}`}
        onClick={handleLinkClick}
        {...tipHandlers("Dashboard", dashboardRoute)}
      >
        <LayoutDashboard className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
        <span className="app-nav-label">Dashboard</span>
      </Link>

      {/* Student: Find books (single, directly before My books) */}
      {isStudent && (
        <Link
          to={S.books}
          aria-label={isRail ? "Find books" : undefined}
          className={`app-nav-item admin-nav-top-item${isFindBooksActive ? " is-active" : ""}`}
          onClick={handleLinkClick}
          {...tipHandlers("Find books", S.books)}
        >
          <Search className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
          <span className="app-nav-label">Find books</span>
        </Link>
      )}

      {/* Dropdown groups */}
      {navGroups.map((group) => {
        const Icon = group.icon;
        const isOpen = !isRail && openGroupId === group.id;
        const hasActiveChild = activeGroupId === group.id;
        const collapsedCount = groupBadge(group);
        const panelId = `admin-nav-group-${group.id}`;

        return (
          <div
            key={group.id}
            className={`admin-nav-dropdown${isOpen ? " is-open" : ""}`}
          >
            <button
              type="button"
              className={`app-nav-item app-nav-group-trigger${hasActiveChild && !isOpen ? " is-active" : ""}${hasActiveChild && isOpen ? " is-group-active" : ""}`}
              aria-expanded={isRail ? flyout?.groupId === group.id : isOpen}
              aria-controls={isRail ? undefined : panelId}
              aria-label={isRail ? group.label : undefined}
              onClick={(e) => {
                if (isRail) {
                  if (flyout?.groupId === group.id) setFlyout(null);
                  else openFlyoutFor(group.id, e.currentTarget);
                } else {
                  setOpenGroupId((prev) => (prev === group.id ? null : group.id));
                }
              }}
              onMouseEnter={(e) => {
                if (isRail) openFlyoutFor(group.id, e.currentTarget);
              }}
              onMouseLeave={() => {
                if (isRail) scheduleFlyoutClose();
              }}
            >
              <Icon className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
              <span className="app-nav-label">{group.label}</span>
              {!isOpen && collapsedCount > 0 && (
                <span className="admin-nav-count" aria-label={`${collapsedCount} pending`}>
                  {collapsedCount}
                </span>
              )}
              {!isRail && (
                <ChevronDown className="admin-nav-chevron" size={15} strokeWidth={2} aria-hidden="true" />
              )}
            </button>

            {!isRail && (
              <div id={panelId} className="admin-nav-subwrap" aria-hidden={!isOpen}>
                <ul className="admin-nav-sublist">
                  {group.items.map((item) => {
                    const SubIcon = item.icon;
                    const active = item.match(location.pathname, tab);
                    const count = itemBadge(item);
                    return (
                      <li key={item.id} className={`admin-nav-subitem${active ? " is-active" : ""}`}>
                        <Link
                          to={item.to}
                          tabIndex={isOpen ? 0 : -1}
                          aria-current={active ? "page" : undefined}
                          className={`admin-nav-sublink${active ? " is-active" : ""}`}
                          onMouseEnter={() => prefetchRoute(item.to.split("?")[0])}
                          onClick={handleLinkClick}
                        >
                          <span className="admin-nav-subicon" aria-hidden="true">
                            <SubIcon size={13} strokeWidth={2.1} />
                          </span>
                          <span className="admin-nav-sublabel">{item.label}</span>
                          {count > 0 && (
                            <span className="admin-nav-count admin-nav-count--sub">{count}</span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        );
      })}

      {/* Librarian Registration review (single) */}
      {showLibrarianCor && (
        <Link
          to={T.corReview}
          aria-label={isRail ? "Registration review" : undefined}
          className={`app-nav-item admin-nav-top-item${isCorActive ? " is-active" : ""}`}
          onClick={handleLinkClick}
          {...tipHandlers("Registration review", T.corReview)}
        >
          <FileCheck className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
          <span className="app-nav-label">Registration review</span>
          {pendingCorCount > 0 && (
            <span className="admin-nav-count" aria-label={`${pendingCorCount} pending COR reviews`}>
              {pendingCorCount}
            </span>
          )}
        </Link>
      )}

      {/* Student: Registration (COR) & Fines */}
      {isStudent && (
        <>
          <Link
            to={S.cor}
            aria-label={isRail ? "Registration (COR)" : undefined}
            className={`app-nav-item admin-nav-top-item${isStudentCorActive ? " is-active" : ""}`}
            onClick={handleLinkClick}
            {...tipHandlers("Registration (COR)", S.cor)}
          >
            <FileCheck className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
            <span className="app-nav-label">Registration (COR)</span>
            {studentCorNeedsAttention && (
              <span className="admin-nav-attention-dot" aria-label="COR needs attention" />
            )}
          </Link>
          <Link
            to={S.penalties}
            aria-label={isRail ? "Fines" : undefined}
            className={`app-nav-item admin-nav-top-item${isStudentFinesActive ? " is-active" : ""}`}
            onClick={handleLinkClick}
            {...tipHandlers("Fines", S.penalties)}
          >
            <Wallet className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
            <span className="app-nav-label">Fines</span>
            {unpaidPenaltyCount > 0 && (
              <span className="badge badge-danger app-nav-badge" aria-label={`${unpaidPenaltyCount} unpaid penalties`}>
                {unpaidPenaltyCount}
              </span>
            )}
          </Link>
        </>
      )}

      {/* Collapsed icon-rail flyout */}
      {isRail && flyout && flyoutGroup && (
        <div
          className="app-sidebar-flyout"
          role="menu"
          aria-label={flyoutGroup.label}
          style={{ top: flyout.top, left: flyout.left }}
          onMouseEnter={cancelFlyoutClose}
          onMouseLeave={scheduleFlyoutClose}
        >
          <p className="app-sidebar-flyout__title">{flyoutGroup.label}</p>
          <ul className="app-sidebar-flyout__list">
            {flyoutGroup.items.map((item) => {
              const SubIcon = item.icon;
              const active = item.match(location.pathname, tab);
              const count = itemBadge(item);
              return (
                <li key={item.id} role="none">
                  <Link
                    to={item.to}
                    role="menuitem"
                    aria-current={active ? "page" : undefined}
                    className={`app-sidebar-flyout__link${active ? " is-active" : ""}`}
                    onMouseEnter={() => prefetchRoute(item.to.split("?")[0])}
                    onClick={handleLinkClick}
                  >
                    <span className="app-sidebar-flyout__left">
                      <span className="admin-nav-subicon admin-nav-subicon--flyout" aria-hidden="true">
                        <SubIcon size={13} strokeWidth={2.1} />
                      </span>
                      <span>{item.label}</span>
                    </span>
                    {count > 0 && <span className="admin-nav-count admin-nav-count--sub">{count}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
