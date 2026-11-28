import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import Tabs from "@/components/ui/Tabs";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import { FinesManagementPanel } from "./FinesManagementPage";
import { PaymentRecordingPanel } from "./PaymentRecordingPage";

export type StaffFineTab = "fines" | "payments";

const TAB_CONFIG: { key: StaffFineTab; label: string }[] = [
  { key: "fines", label: "Fines" },
  { key: "payments", label: "Record payment" },
];

export default function StaffFinesHubPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const fineId = searchParams.get("fineId");

  // If a fineId is present in query parameters and no explicit tab is specified, activate payments tab
  const activeTab: StaffFineTab = rawTab === "payments" || (Boolean(fineId) && rawTab !== "fines")
    ? "payments"
    : "fines";

  const handleTabChange = (nextTab: StaffFineTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    if (nextTab !== "payments") {
      nextParams.delete("fineId");
    }
    setSearchParams(nextParams);
  };

  return (
    <div className="page">
      <PageHero
        eyebrow="Fines"
        title="Fines and payments"
        description="Track outstanding penalties and record cash payments at the library desk."
        leading={<BackButton fallback={user?.role === "ADMIN" ? ROUTES.admin.dashboard : ROUTES.staff.dashboard} />}
        compact
      />

      <Tabs<StaffFineTab>
        tabs={TAB_CONFIG}
        active={activeTab}
        onChange={handleTabChange}
        ariaLabel="Staff fines and payments tabs"
        idPrefix="staff-fines"
      />

      <div
        id={`staff-fines-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-fines-tab-${activeTab}`}
        className="tab-panel-container"
      >
        {activeTab === "fines" && <FinesManagementPanel />}
        {activeTab === "payments" && <PaymentRecordingPanel />}
      </div>
    </div>
  );
}
