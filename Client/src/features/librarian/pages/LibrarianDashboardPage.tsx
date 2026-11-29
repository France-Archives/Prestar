import { Link, Navigate } from "react-router-dom";
import { ClipboardCheck, PackageCheck } from "lucide-react";
import PageHero from "@/components/layout/PageHero";
import OperationalCountCards from "@/features/dashboard/OperationalCountCards";
import { DashboardLiveStatus } from "@/features/dashboard/DashboardVisuals";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";

export default function LibrarianDashboardPage() {
  const { user } = useAuth();
  const adminView = user?.role === "ADMIN";

  if (adminView) return <Navigate to={ROUTES.admin.dashboard} replace />;

  return (
    <div className="page librarian-dashboard-page">
      <PageHero
        eyebrow={adminView ? "Admin · circulation" : "Librarian"}
        title="Circulation dashboard"
        description="Current circulation activity across the library."
      />
      <div className="dashboard-action-row">
        <div className="dashboard-action-row__chips">
          <Link to={`${ROUTES.staff.requests}?tab=release`} className="dashboard-action-chip">
            <PackageCheck size={15} aria-hidden="true" />
            <span>Books to release</span>
          </Link>
          <Link to={ROUTES.staff.requests} className="dashboard-action-chip">
            <ClipboardCheck size={15} aria-hidden="true" />
            <span>Borrowing requests</span>
          </Link>
        </div>
        <div className="dashboard-action-row__live">
          <DashboardLiveStatus />
        </div>
      </div>
      <OperationalCountCards />
    </div>
  );
}