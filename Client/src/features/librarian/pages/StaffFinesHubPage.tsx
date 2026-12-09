import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import { FinesManagementPanel } from "./FinesManagementPage";
import { PaymentRecordingPanel } from "./PaymentRecordingPage";

export type StaffFineTab = "fines" | "payments";

const HERO_COPY: Record<StaffFineTab, { title: string; description: string }> = {
  fines: {
    title: "Fines",
    description: "Track unpaid, paid, and waived student penalties.",
  },
  payments: {
    title: "Record payment",
    description: "Record cash payments at the library desk and review payment history.",
  },
};

export default function StaffFinesHubPage() {
  const [searchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const fineId = searchParams.get("fineId");

  // If a fineId is present in query parameters and no explicit tab is specified, activate payments tab
  const activeTab: StaffFineTab = rawTab === "payments" || (Boolean(fineId) && rawTab !== "fines")
    ? "payments"
    : "fines";
  const hero = HERO_COPY[activeTab];

  return (
    <div className="page staff-hub-page">
      <PageHero
        title={hero.title}
        description={hero.description}
        compact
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
