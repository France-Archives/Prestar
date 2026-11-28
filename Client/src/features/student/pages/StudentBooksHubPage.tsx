import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import Tabs from "@/components/ui/Tabs";
import { ROUTES } from "@/app/routeConfig";
import { MyBorrowingsPanel } from "./MyBorrowingsPage";
import { MyRequestsPanel } from "./MyRequestsPage";
import { MyReservationsPanel } from "./MyReservationsPage";
import { RenewalRequestsPanel } from "./RenewalRequestsPage";
import { BorrowingHistoryPanel } from "./BorrowingHistoryPage";

export type StudentBookTab = "loans" | "requests" | "waiting" | "renewals" | "history";

const VALID_TABS: readonly StudentBookTab[] = ["loans", "requests", "waiting", "renewals", "history"];

const TAB_CONFIG: { key: StudentBookTab; label: string }[] = [
  { key: "loans", label: "Active loans" },
  { key: "requests", label: "Requests" },
  { key: "waiting", label: "Waiting list" },
  { key: "renewals", label: "Extensions" },
  { key: "history", label: "History" },
];

export default function StudentBooksHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: StudentBookTab = rawTab && VALID_TABS.includes(rawTab as StudentBookTab)
    ? (rawTab as StudentBookTab)
    : "loans";

  const handleTabChange = (nextTab: StudentBookTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    // If navigating away from waiting list, clear reservationId so it doesn't leak
    if (nextTab !== "waiting") {
      nextParams.delete("reservationId");
    }
    setSearchParams(nextParams);
  };

  return (
    <div className="page">
      <PageHero
        eyebrow="Student"
        title="My books"
        description="Returns are confirmed by library staff at the desk. Bring the book to the library."
        leading={<BackButton fallback={ROUTES.student.dashboard} />}
      />

      <Tabs<StudentBookTab>
        tabs={TAB_CONFIG}
        active={activeTab}
        onChange={handleTabChange}
        ariaLabel="My books sections"
        idPrefix="student-books"
      />

      {/* Lazy-mount: only the active tab's panel is mounted into DOM and fetches data */}
      <div
        id={`student-books-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`student-books-tab-${activeTab}`}
        style={{ marginTop: 14 }}
      >
        {activeTab === "loans" && <MyBorrowingsPanel />}
        {activeTab === "requests" && <MyRequestsPanel />}
        {activeTab === "waiting" && <MyReservationsPanel />}
        {activeTab === "renewals" && <RenewalRequestsPanel />}
        {activeTab === "history" && <BorrowingHistoryPanel />}
      </div>
    </div>
  );
}
