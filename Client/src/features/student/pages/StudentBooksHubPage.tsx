import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import { MyBorrowingsPanel } from "./MyBorrowingsPage";
import { MyRequestsPanel } from "./MyRequestsPage";
import { MyReservationsPanel } from "./MyReservationsPage";
import { RenewalRequestsPanel } from "./RenewalRequestsPage";
import { BorrowingHistoryPanel } from "./BorrowingHistoryPage";

export type StudentBookTab = "loans" | "requests" | "waiting" | "renewals" | "history";

const VALID_TABS: readonly StudentBookTab[] = ["loans", "requests", "waiting", "renewals", "history"];

const HERO_COPY: Record<StudentBookTab, { title: string; description: string }> = {
  loans: {
    title: "Active loans",
    description: "Books currently checked out to you. Bring the book to the library desk to return.",
  },
  requests: {
    title: "Requests",
    description: "Track your borrowing requests and approved copies ready for pickup.",
  },
  waiting: {
    title: "Waiting list",
    description: "See your place in the reservation queue and offered copies waiting for pickup.",
  },
  renewals: {
    title: "Renewals",
    description: "Review your loan renewal history and extended due dates.",
  },
  history: {
    title: "History",
    description: "View your past borrowed and returned books.",
  },
};

export default function StudentBooksHubPage() {
  const [searchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: StudentBookTab = rawTab && VALID_TABS.includes(rawTab as StudentBookTab)
    ? (rawTab as StudentBookTab)
    : "loans";
  const hero = HERO_COPY[activeTab];

  return (
    <div className="page student-books-page">
      <PageHero
        title={hero.title}
        description={hero.description}
        compact
      />

      {/* Lazy-mount: only the active tab's panel is mounted into DOM and fetches data */}
      <div
        id={`student-books-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`student-books-tab-${activeTab}`}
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
