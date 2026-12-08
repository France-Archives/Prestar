import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import Tabs from "@/components/ui/Tabs";
import { useAuth } from "@/hooks/useAuth";
import { can } from "@/utils/permissions";
import { ArchivedBooksPanel, ManageBooksPanel } from "./ManageBooksPage";
import { ManageCategoriesPanel } from "./ManageCategoriesPage";
import { ManageAuthorsPanel } from "./ManageAuthorsPage";
import { ShelfLocatorPanel } from "./ShelfLocatorPage";
import { MaintenanceCopiesPanel } from "./MaintenanceCopiesPage";
import "./StaffBooksHub.css";

export type StaffBookTab = "books" | "archived" | "categories" | "authors" | "shelves" | "maintenance";

const TAB_CONFIG: { key: StaffBookTab; label: string }[] = [
  { key: "books", label: "Books" },
  { key: "archived", label: "Archived books" },
  { key: "categories", label: "Categories" },
  { key: "authors", label: "Authors" },
  { key: "shelves", label: "Shelf locations" },
  { key: "maintenance", label: "Damaged and lost copies" },
];

export default function StaffBooksHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  // The archived list needs catalog access; other staff never see the tab.
  const tabs = TAB_CONFIG.filter((tab) => tab.key !== "archived" || can(user, "CATALOG_MANAGE"));
  const rawTab = searchParams.get("tab");
  const activeTab: StaffBookTab = tabs.find((tab) => tab.key === rawTab)?.key ?? "books";

  const handleTabChange = (nextTab: StaffBookTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams);
  };

  return (
    <div className="page">
      <PageHero
        title="Books"
        description="Manage the book catalog, categories, authors, shelf locations, and maintenance copies."
        compact
      />

      <Tabs<StaffBookTab>
        tabs={tabs}
        active={activeTab}
        onChange={handleTabChange}
        ariaLabel="Staff books and catalog tabs"
        idPrefix="staff-books"
      />

      <div
        id={`staff-books-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`staff-books-tab-${activeTab}`}
        className="tab-panel-container staff-books-hub__panel"
      >
        {activeTab === "books" && <ManageBooksPanel />}
        {activeTab === "archived" && <ArchivedBooksPanel />}
        {activeTab === "categories" && <ManageCategoriesPanel />}
        {activeTab === "authors" && <ManageAuthorsPanel />}
        {activeTab === "shelves" && <ShelfLocatorPanel />}
        {activeTab === "maintenance" && <MaintenanceCopiesPanel />}
      </div>
    </div>
  );
}
