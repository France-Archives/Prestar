import { useSearchParams } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import { useAuth } from "@/hooks/useAuth";
import { can } from "@/utils/permissions";
import { ArchivedBooksPanel, ManageBooksPanel } from "./ManageBooksPage";
import { ManageCategoriesPanel } from "./ManageCategoriesPage";
import { ManageAuthorsPanel } from "./ManageAuthorsPage";
import { ShelfLocatorPanel } from "./ShelfLocatorPage";
import { MaintenanceCopiesPanel } from "./MaintenanceCopiesPage";
import "./StaffBooksHub.css";

export type StaffBookTab = "books" | "archived" | "categories" | "authors" | "shelves" | "maintenance";

const VALID_TABS: readonly StaffBookTab[] = ["books", "archived", "categories", "authors", "shelves", "maintenance"];

const HERO_COPY: Record<StaffBookTab, { title: string; description: string }> = {
  books: {
    title: "All books",
    description: "Add, edit, archive, and manage copies across the library catalog.",
  },
  archived: {
    title: "Archived books",
    description: "Review archived titles and restore them to the active catalog.",
  },
  categories: {
    title: "Categories",
    description: "Organize catalog categories for browsing and reporting.",
  },
  authors: {
    title: "Authors",
    description: "Manage author records linked to catalog titles.",
  },
  shelves: {
    title: "Shelf locations",
    description: "Assign and update physical shelf locations for book copies.",
  },
  maintenance: {
    title: "Damaged and lost",
    description: "Track copies under maintenance, marked lost, or withdrawn.",
  },
};

export default function StaffBooksHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const canArchive = can(user, "CATALOG_MANAGE");
  const rawTab = searchParams.get("tab") as StaffBookTab | null;
  const activeTab: StaffBookTab =
    rawTab && VALID_TABS.includes(rawTab) && (rawTab !== "archived" || canArchive)
      ? rawTab
      : "books";
  const hero = HERO_COPY[activeTab];

  const handleTabChange = (nextTab: StaffBookTab) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    setSearchParams(nextParams);
  };

  return (
    <div className="page">
      <PageHero
        title={hero.title}
        description={hero.description}
        compact
      />

      {canArchive && (activeTab === "books" || activeTab === "archived") && (
        <div className="admin-books-archive-toggle" role="group" aria-label="Book catalog status">
          <button
            type="button"
            className={`admin-books-archive-toggle__btn${activeTab === "books" ? " is-active" : ""}`}
            aria-pressed={activeTab === "books"}
            onClick={() => handleTabChange("books")}
          >
            Active
          </button>
          <button
            type="button"
            className={`admin-books-archive-toggle__btn${activeTab === "archived" ? " is-active" : ""}`}
            aria-pressed={activeTab === "archived"}
            onClick={() => handleTabChange("archived")}
          >
            Archived
          </button>
        </div>
      )}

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
