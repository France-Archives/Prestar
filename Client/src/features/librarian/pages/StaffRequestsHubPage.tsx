import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import Tabs from "@/components/ui/Tabs";
import { ROUTES } from "@/app/routeConfig";
import { BorrowingRequestsPanel } from "./BorrowingRequestsPage";
import { BooksToReleasePanel } from "./BooksToReleasePage";

export type StaffRequestTab = "requests" | "release";

const TAB_CONFIG: { key: StaffRequestTab; label: string }[] = [
  { key: "requests", label: "All requests" },
  { key: "release", label: "Ready for pickup" },
];

export default function StaffRequestsHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: StaffRequestTab = rawTab === "release" ? "release" : "requests";

  const handleTabChange = (nextTab: StaffRequestTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams);
  };

  return (
    <div className="page">
      <PageHero
        eyebrow="Circulation"
        title="Requests"
        description="Manage borrowing requests and prepare approved copies for pickup."
        leading={<BackButton fallback={ROUTES.staff.dashboard} />}
        compact
      />

      <Tabs<StaffRequestTab>
        tabs={TAB_CONFIG}
        active={activeTab}
        onChange={handleTabChange}
        ariaLabel="Staff requests tabs"
        idPrefix="staff-requests"
      />

      <div
        id={`staff-requests-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-requests-tab-${activeTab}`}
        className="tab-panel-container"
      >
        {activeTab === "requests" && <BorrowingRequestsPanel />}
        {activeTab === "release" && <BooksToReleasePanel />}
      </div>
    </div>
  );
}
