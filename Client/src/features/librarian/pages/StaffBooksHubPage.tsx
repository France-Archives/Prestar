import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import Tabs from "@/components/ui/Tabs";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import { ManageBooksPanel } from "./ManageBooksPage";
import { ManageCategoriesPanel } from "./ManageCategoriesPage";
import { ManageAuthorsPanel } from "./ManageAuthorsPage";
import { ShelfLocatorPanel } from "./ShelfLocatorPage";
import { MaintenanceCopiesPanel } from "./MaintenanceCopiesPage";

export type StaffBookTab = "books" | "categories" | "authors" | "shelves" | "maintenance";

const VALID_TABS: readonly StaffBookTab[] = ["books", "categories", "authors", "shelves", "maintenance"];

const TAB_CONFIG: { key: StaffBookTab; label: string }[] = [
  { key: "books", label: "Books" },
  { key: "categories", label: "Categories" },
  { key: "authors", label: "Authors" },
  { key: "shelves", label: "Shelf locations" },
  { key: "maintenance", label: "Damaged and lost copies" },
];

export default function StaffBooksHubPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: StaffBookTab = rawTab && VALID_TABS.includes(rawTab as StaffBookTab)
    ? (rawTab as StaffBookTab)
    : "books";

  const handleTabChange = (nextTab: StaffBookTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams);
  };

  return (
    <div className="page">
      <PageHero
        eyebrow="Catalog"
        title="Books"
        description="Manage the book catalog, categories, authors, shelf locations, and maintenance copies."
        leading={<BackButton fallback={user?.role === "ADMIN" ? ROUTES.admin.dashboard : ROUTES.staff.dashboard} />}
        compact
      />

      <Tabs<StaffBookTab>
        tabs={TAB_CONFIG}
        active={activeTab}
        onChange={handleTabChange}
        ariaLabel="Staff books and catalog tabs"
        idPrefix="staff-books"
      />

      <div
        id={`staff-books-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-books-tab-${activeTab}`}
        className="tab-panel-container"
      >
        {activeTab === "books" && <ManageBooksPanel />}
        {activeTab === "categories" && <ManageCategoriesPanel />}
        {activeTab === "authors" && <ManageAuthorsPanel />}
        {activeTab === "shelves" && <ShelfLocatorPanel />}
        {activeTab === "maintenance" && <MaintenanceCopiesPanel />}
      </div>
    </div>
  );
}
