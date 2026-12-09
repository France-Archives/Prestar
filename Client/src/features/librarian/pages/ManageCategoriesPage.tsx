import { useState } from "react";
import { Tags } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { InputField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/hooks/useToast";
import { describeError } from "@/utils/errors";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import PageHero from "@/components/layout/PageHero";
import SearchInput from "@/components/forms/SearchInput";
import { useAuth } from "@/hooks/useAuth";
import * as booksService from "@/services/booksService";
import { useAsync } from "@/hooks/useAsync";
import type { CategorySummary } from "@/types";
import { can } from "@/utils/permissions";
import AddCategoryDialog, { addCreatedCategory } from "../components/AddCategoryDialog";

export function ManageCategoriesPanel() {
  return <ManageCategoriesPage hideHero />;
}

export default function ManageCategoriesPage({ hideHero = false }: { hideHero?: boolean } = {}) {
  const list = useAsync(() => booksService.listCategories(), []);
  const { user } = useAuth();
  const canManage = can(user, "CATALOG_MANAGE");
  const [createdCategories, setCreatedCategories] = useState<CategorySummary[]>([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [search, setSearch] = useState("");
  const toast = useToast();
  const [renaming, setRenaming] = useState<CategorySummary | null>(null);
  const [newName, setNewName] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<CategorySummary | null>(null);

  // After a rename or delete the Server list is the truth; drop the locally added copies.
  const reload = async () => {
    setCreatedCategories([]);
    await list.reload();
  };
  const rename = async () => {
    if (!renaming) return;
    if (!newName.trim()) return setRenameError("A name is required.");
    setBusy(true);
    setRenameError(null);
    try {
      await booksService.saveCategory({ name: newName.trim() }, renaming.id);
      toast.success("Category renamed.");
      setRenaming(null);
      await reload();
    } catch (e) {
      setRenameError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const categories = (list.data ?? []).reduce<CategorySummary[]>((items, category) => (
    addCreatedCategory(items, category).categories
  ), []);
  const mergedCategories = createdCategories.reduce<CategorySummary[]>((items, category) => (
    addCreatedCategory(items, category).categories
  ), categories);
  const visibleCategories = mergedCategories.filter((category) =>
    `${category.name} ${category.description ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const columns: Column<CategorySummary>[] = [
    { key: "name", header: "Name", className: "category-name-cell", mobilePrimary: true, render: (category) => <span className="category-name-cell__content"><Tags size={18} aria-hidden="true" /><strong>{category.name}</strong></span> },
    { key: "description", header: "Description", className: "category-description-cell", render: (category) => category.description ? <span className="category-description-clamp">{category.description}</span> : <em className="category-no-description">No description</em> },
    ...(canManage ? [{
      key: "actions",
      header: "Actions",
      render: (category: CategorySummary) => (
        <div className="table-actions">
          <Button variant="ghost" size="sm" onClick={() => { setRenaming(category); setNewName(category.name); setRenameError(null); }}>Rename</Button>
          <Button variant="danger-outline" size="sm" onClick={() => setDeleting(category)}>Delete</Button>
        </div>
      ),
    }] : []),
  ];

  return (
    <div className={hideHero ? "panel-content staff-books-panel manage-categories-page" : "page staff-books-panel manage-categories-page"}>
      {!hideHero && (
        <PageHero
          title="Categories"
          description="Book categories shown in the catalog filters."
          compact
          actions={canManage ? <Button onClick={() => setAddingCategory(true)}>Add category</Button> : undefined}
        />
      )}
      <div className="staff-books-toolbar">
        <div className="staff-books-toolbar__search">
          <SearchInput value={search} onChange={setSearch} placeholder="Search category name or description…" />
        </div>
        {hideHero && canManage && (
          <div className="staff-books-toolbar__action">
            <Button onClick={() => setAddingCategory(true)}>Add category</Button>
          </div>
        )}
      </div>
      {list.loading ? (
        <LoadingState rows={4} />
      ) : list.error ? (
        <ErrorState message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <div className="card">
          <DataTable columns={columns} rows={visibleCategories} rowKey={(category) => category.id} empty={search.trim() ? "No categories match your search." : "No categories yet."} />
        </div>
      )}
      {!canManage && <Alert kind="info">You do not have catalog management access.</Alert>}
      {renaming && (
        <Modal
          title={`Rename ${renaming.name}`}
          onClose={busy ? () => undefined : () => setRenaming(null)}
          footer={<>
            <Button variant="ghost" onClick={() => setRenaming(null)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void rename()} loading={busy}>Save</Button>
          </>}
        >
          <InputField label="Name" value={newName} maxLength={100} onChange={(e) => setNewName(e.target.value)} />
          {renameError && <Alert kind="error">{renameError}</Alert>}
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete category ${deleting.name}?`}
          message="A category that books use (archived ones included) cannot be deleted. Move those books first."
          details={[{ label: "Category", value: deleting.name }]}
          variant="destructive"
          confirmLabel="Delete category"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await booksService.deleteCategory(deleting.id);
            toast.success("Category deleted.");
            await reload();
          }}
        />
      )}
      {addingCategory && canManage && (
        <AddCategoryDialog
          onClose={() => setAddingCategory(false)}
          onCreated={(category) => {
            setCreatedCategories((current) => addCreatedCategory(current, category).categories);
          }}
        />
      )}
    </div>
  );
}