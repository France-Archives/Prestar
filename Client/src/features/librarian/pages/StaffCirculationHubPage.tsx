import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import Tabs from "@/components/ui/Tabs";
import { ReturnsPanel } from "./ReturnsPage";
import { RenewalManagementPanel } from "./RenewalManagementPage";
import { ReservationsQueuePanel } from "./ReservationsQueuePage";

export type StaffCirculationTab = "returns" | "extensions" | "waiting";

const VALID_TABS: readonly StaffCirculationTab[] = ["returns", "extensions", "waiting"];

const TAB_CONFIG: { key: StaffCirculationTab; label: string }[] = [
  { key: "returns", label: "Returns and loans" },
  { key: "extensions", label: "Renewals" },
  { key: "waiting", label: "Waiting list" },
];

export default function StaffCirculationHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: StaffCirculationTab = rawTab && VALID_TABS.includes(rawTab as StaffCirculationTab)
    ? (rawTab as StaffCirculationTab)
    : "returns";

  const handleTabChange = (nextTab: StaffCirculationTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams);
  };

  const tabsBar = (
    <Tabs<StaffCirculationTab>
      tabs={TAB_CONFIG}
      active={activeTab}
      onChange={handleTabChange}
      ariaLabel="Staff circulation tabs"
      idPrefix="staff-circulation"
    />
  );

  return (
    <div className="page staff-hub-page">
      <PageHero
        title="Loans and returns"
        description="Confirm returns, record copy condition, review renewals and manage the waitlist."
        compact
      />

      <div
        id={`staff-circulation-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-circulation-tab-${activeTab}`}
        className="tab-panel-container"
      >
        {activeTab === "returns" && <ReturnsPanel toolbarHeader={tabsBar} />}
        {activeTab === "extensions" && <RenewalManagementPanel toolbarHeader={tabsBar} />}
        {activeTab === "waiting" && <ReservationsQueuePanel toolbarHeader={tabsBar} />}
      </div>
    </div>
  );
}
