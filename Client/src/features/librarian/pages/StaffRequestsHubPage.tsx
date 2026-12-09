import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import { BorrowingRequestsPanel } from "./BorrowingRequestsPage";
import { BooksToReleasePanel } from "./BooksToReleasePage";

export type StaffRequestTab = "requests" | "release";

const HERO_COPY: Record<StaffRequestTab, { title: string; description: string }> = {
  requests: {
    title: "Requests",
    description: "Review and cancel student borrowing requests. Hand over books in Ready for pickup.",
  },
  release: {
    title: "Ready for pickup",
    description: "Scan student codes and hand over approved copies at the desk.",
  },
};

export default function StaffRequestsHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const handoverId = searchParams.get("handover");
  const activeTab: StaffRequestTab = rawTab === "release" ? "release" : "requests";
  const hero = HERO_COPY[activeTab];

  const clearHandoverParam = () => {
    if (!searchParams.has("handover")) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("handover");
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="page staff-hub-page">
      <PageHero
        title={hero.title}
        description={hero.description}
        compact
      />

      <div
        id={`staff-requests-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-requests-tab-${activeTab}`}
        className="tab-panel-container"
      >
        {activeTab === "requests" && (
          <BorrowingRequestsPanel
            initialHandoverId={handoverId}
            onHandoverClose={clearHandoverParam}
          />
        )}
        {activeTab === "release" && (
          <BooksToReleasePanel
            initialHandoverId={handoverId}
            onHandoverClose={clearHandoverParam}
          />
        )}
      </div>
    </div>
  );
}
