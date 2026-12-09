import { useRef, useState, type MouseEvent, type FocusEvent } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import { prefetchRoute } from "@/app/router";
import { useAuth } from "@/hooks/useAuth";
import { useAsync } from "@/hooks/useAsync";
import AdminSidebarNav from "./AdminSidebarNav";
import { useConfirm } from "@/hooks/useConfirm";
import * as finesService from "@/services/finesService";

interface SidebarProps {
  collapsed: boolean; // desktop: icon rail
  drawerOpen: boolean; // mobile: off-canvas drawer
  isDesktop: boolean;
  onCloseDrawer: () => void;
}

interface Tip {
  label: string;
  top: number;
  left: number;
}

export default function Sidebar({ collapsed, drawerOpen, isDesktop, onCloseDrawer }: SidebarProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const penalties = useAsync(() => finesService.getMyPenalties(), [user?.id], user?.role === "STUDENT");
  const unpaidPenaltyCount = penalties.data?.fines.filter((fine) => fine.balance > 0).length ?? 0;
  const [tip, setTip] = useState<Tip | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const signOutConfirmation = useConfirm();

  if (!user) return null;

  // Tooltip only while the rail is collapsed on desktop. It is position: fixed, so the scrolling nav cannot clip it.
  const showTip = (label: string, el: HTMLElement) => {
    if (!collapsed || !isDesktop) return;
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 10 });
  };
  const hideTip = () => setTip(null);
  const tipHandlers = (label: string, to?: string) => ({
    onMouseEnter: (e: MouseEvent<HTMLElement>) => {
      if (to) prefetchRoute(to);
      showTip(label, e.currentTarget);
    },
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (to) prefetchRoute(to);
      showTip(label, e.currentTarget);
    },
    onMouseLeave: hideTip,
    onBlur: hideTip,
  });

  const signOut = async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    onCloseDrawer();
    try {
      await logout();
      navigate(ROUTES.login, { replace: true });
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };

  return (
    <>
      {/* `inert` takes the closed mobile drawer out of the tab order. On desktop the sidebar is always live. */}
      <aside id="app-sidebar" aria-label="Sidebar" className="app-sidebar" inert={!isDesktop && !drawerOpen}>
        <nav className="app-sidebar__nav" aria-label="Main navigation" onScroll={hideTip}>
          <AdminSidebarNav
            user={user}
            collapsed={collapsed}
            isDesktop={isDesktop}
            onCloseDrawer={onCloseDrawer}
            unpaidPenaltyCount={penalties.data && penalties.data.totalBalance > 0 ? unpaidPenaltyCount : 0}
            tipHandlers={tipHandlers}
          />
        </nav>

        <div className="app-sidebar__foot">
          <button
            type="button"
            className="app-nav-item app-nav-item--danger"
            aria-label="Sign out"
            onClick={() => signOutConfirmation.ask({
              title: "Sign out?",
              message: "You will be signed out of this session and returned to the login page.",
              confirmLabel: "Sign out",
              onConfirm: signOut,
            })}
            disabled={signingOut}
            {...tipHandlers("Sign out")}
          >
            <LogOut className="app-nav-icon" strokeWidth={1.9} aria-hidden="true" />
            <span className="app-nav-label">Sign out</span>
          </button>
        </div>
      </aside>
      {signOutConfirmation.dialog}

      {tip && (
        <div className="app-tooltip" role="tooltip" style={{ top: tip.top, left: tip.left, transform: "translateY(-50%)" }}>
          {tip.label}
        </div>
      )}
    </>
  );
}