import { useState } from "react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import ErrorState from "@/components/feedback/ErrorState";
import { InputField } from "@/components/forms/FormField";
import SearchInput from "@/components/forms/SearchInput";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import PageHero from "@/components/layout/PageHero";
import { useToast } from "@/hooks/useToast";
import { describeError } from "@/utils/errors";

interface Item {
  id: string;
  name: string;
}

interface NameListManagerProps {
  title: string;
  description: string;
  noun: string;
  items: Item[] | null;
  loading: boolean;
  error: string | null;
  hideHero?: boolean;
  readOnly?: boolean;
  onReload: () => void;
  onSave: (name: string, id?: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
}

// Author management list (create, rename, delete). The Server refuses to delete an author linked to books.
export default function NameListManager({ title, description, noun, items, loading, error, hideHero = false, readOnly = false, onReload, onSave, onDelete }: NameListManagerProps) {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const openForm = (target: Item | "new") => {
    setEditing(target);
    setName(target === "new" ? "" : target.name);
    setFormError(null);
  };

  const save = async () => {
    if (!name.trim()) return setFormError("A name is required.");
    setBusy(true);
    setFormError(null);
    try {
      await onSave(name.trim(), editing && editing !== "new" ? editing.id : undefined);
      toast.success(`${noun} saved.`);
      setEditing(null);
      onReload();
    } catch (e) {
      setFormError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Item>[] = [
    { key: "name", header: "Name" },
    ...(readOnly ? [] : [{
      key: "actions",
      header: "Actions",
      render: (i: Item) => (
        <div className="table-actions">
          <Button variant="ghost" size="sm" onClick={() => openForm(i)}>
            Edit
          </Button>
          <Button variant="danger-outline" size="sm" onClick={() => setDeleting(i)}>
            Delete
          </Button>
        </div>
      ),
    }]),
  ];

  const visibleItems = (items ?? []).filter((item) =>
    item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );

  return (
    <div className={hideHero ? "panel-content staff-books-panel" : "page staff-books-panel"}>
      {!hideHero && (
        <PageHero title={title} description={description} compact actions={readOnly ? undefined : <Button onClick={() => openForm("new")}>Add {noun.toLowerCase()}</Button>} />
      )}
      <div className="staff-books-toolbar">
        <div className="staff-books-toolbar__search">
          <SearchInput value={search} onChange={setSearch} placeholder={`Search ${noun.toLowerCase()}s…`} />
        </div>
        {hideHero && !readOnly && (
          <div className="staff-books-toolbar__action">
            <Button onClick={() => openForm("new")}>Add {noun.toLowerCase()}</Button>
          </div>
        )}
      </div>
      {loading ? (
        <LoadingState rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={onReload} />
      ) : (
        <div className="card">
          <DataTable
            columns={columns}
            rows={visibleItems}
            rowKey={(i) => i.id}
            empty={search.trim() ? `No ${noun.toLowerCase()}s match your search.` : `No ${noun.toLowerCase()}s yet.`}
          />
        </div>
      )}
      {editing && (
        <Modal
          title={editing === "new" ? `Add ${noun.toLowerCase()}` : `Edit ${noun.toLowerCase()}`}
          onClose={busy ? () => undefined : () => setEditing(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={save} loading={busy}>
                Save
              </Button>
            </>
          }
        >
          <InputField label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          {formError && <Alert kind="error">{formError}</Alert>}
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${noun.toLowerCase()} ${deleting.name}?`}
          message={`${deleting.name} will be removed. An ${noun.toLowerCase()} linked to books (archived ones included) cannot be deleted.`}
          details={[{ label: noun, value: deleting.name }]}
          variant="destructive"
          confirmLabel={`Delete ${noun.toLowerCase()}`}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await onDelete(deleting.id);
            toast.success(`${noun} deleted.`);
            onReload();
          }}
        />
      )}
    </div>
  );
}