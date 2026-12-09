import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import { ReturnsPanel } from "./ReturnsPage";
import { RenewalManagementPanel } from "./RenewalManagementPage";
import { ReservationsQueuePanel } from "./ReservationsQueuePage";

export type StaffCirculationTab = "returns" | "extensions" | "waiting";

const VALID_TABS: readonly StaffCirculationTab[] = ["returns", "extensions", "waiting"];

const HERO_COPY: Record<StaffCirculationTab, { title: string; description: string }> = {
  returns: {
    title: "Loans and returns",
    description: "Confirm returned books, record copy condition, and track overdue loans.",
  },
  extensions: {
    title: "Renewals",
    description: "Review student loan renewal history and extended due dates.",
  },
  waiting: {
    title: "Waiting list",
    description: "Manage reservation queues and offered copies waiting for pickup.",
  },
};

export default function StaffCirculationHubPage() {
  const [searchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: StaffCirculationTab = rawTab && VALID_TABS.includes(rawTab as StaffCirculationTab)
    ? (rawTab as StaffCirculationTab)
    : "returns";
  const hero = HERO_COPY[activeTab];

  return (
    <div className="page staff-hub-page">
      <PageHero
        title={hero.title}
        description={hero.description}
        compact
      />

      <div
        id={`staff-circulation-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-circulation-tab-${activeTab}`}
        className="tab-panel-container"
      >
        {activeTab === "returns" && <ReturnsPanel />}
        {activeTab === "extensions" && <RenewalManagementPanel />}
        {activeTab === "waiting" && <ReservationsQueuePanel />}
      </div>
    </div>
  );
}
