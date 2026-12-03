import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import PublicNavbar from "@/components/navigation/PublicNavbar";
import PublicFooter from "@/features/public-site/components/PublicFooter";
import ScrollProgress from "@/components/ui/ScrollProgress";
import { syncScrollLockSafetyNet } from "@/utils/scrollLock";

export default function PublicLayout() {
  const { pathname } = useLocation();

  useEffect(() => {
    syncScrollLockSafetyNet();
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <ScrollProgress />
      <PublicNavbar />
      <main className="flex-1" style={{ paddingTop: "var(--header-h, 4.25rem)" }}>
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}