import { useRef, useState } from "react";
import Button from "@/components/common/Button";
import Card from "@/components/ui/Card";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import Alert from "@/components/feedback/Alert";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ErrorState from "@/components/feedback/ErrorState";
import { InputField } from "@/components/forms/FormField";
import Modal from "@/components/ui/Modal";
import { useAsync } from "@/hooks/useAsync";
import * as booksService from "@/services/booksService";
import type { ShelfSummary } from "@/services/booksService";

export default function ShelvesPanel() {
  const overview = useAsync(() => booksService.listShelfOverview(), []);
  const [busy, setBusy] = useState(false);
  const [shelfForm, setShelfForm] = useState<{ shelf?: ShelfSummary; name: string } | null>(null);
  const [shelfToDelete, setShelfToDelete] = useState<ShelfSummary | null>(null);
  const [shelfError, setShelfError] = useState<string | null>(null);
  const submitting = useRef(false);

  const saveShelf = async () => {
    if (!shelfForm || !shelfForm.name.trim() || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setShelfError(null);
    try {
      const { shelf, name } = shelfForm;
      if (shelf?.id) await booksService.renameShelf(shelf.id, name);
      else await booksService.createShelf(name);
      setShelfForm(null);
      void overview.reload();
    } catch (error) {
      setShelfError(error instanceof Error ? error.message : "Unable to save the shelf.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const removeShelf = async () => {
    if (!shelfToDelete?.id) return;
    await booksService.deleteShelf(shelfToDelete.id);
    setShelfToDelete(null);
    void overview.reload();
  };
  const shelfColumns: Column<ShelfSummary>[] = [
    { key: "name", header: "Shelf", mobilePrimary: true, render: (shelf) => shelf.name },
    { key: "copies", header: "Copies", render: (shelf) => shelf.totalCopies },
    {
      key: "actions",
      header: "Actions",
      render: (shelf) => (
        <div className="table-actions">
          <Button size="sm" variant="secondary" onClick={() => { setShelfError(null); setShelfForm({ shelf, name: shelf.name }); }}>Rename</Button>
          <Button size="sm" variant="ghost" disabled={shelf.totalCopies > 0} onClick={() => setShelfToDelete(shelf)}>Delete</Button>
          {shelf.totalCopies > 0 && <span className="muted">Move its {shelf.totalCopies} copies off first</span>}
        </div>
      ),
    },
  ];

  return (
    <div className="panel-content staff-books-panel">
      {overview.error && <ErrorState message={overview.error} onRetry={() => void overview.reload()} />}

      {overview.data && (
        <Card
          title="Shelves"
          padded={false}
          actions={<Button size="sm" onClick={() => { setShelfError(null); setShelfForm({ name: "" }); }}>Add shelf</Button>}
        >
          {overview.data.shelves.length > 0 && <DataTable columns={shelfColumns} rows={overview.data.shelves} rowKey={(shelf) => shelf.id ?? shelf.name} empty="No shelves yet." />}
        </Card>
      )}

      {shelfForm && (
        <Modal
          size="confirm"
          title={shelfForm.shelf ? `Rename ${shelfForm.shelf.name}` : "Add shelf"}
          onClose={busy ? () => undefined : () => setShelfForm(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setShelfForm(null)} disabled={busy}>Cancel</Button>
              <Button onClick={() => void saveShelf()} loading={busy} disabled={busy || !shelfForm.name.trim()}>Save</Button>
            </>
          }
        >
          <InputField label="Shelf name" value={shelfForm.name} maxLength={100} onChange={(event) => setShelfForm({ ...shelfForm, name: event.target.value })} required />
          {shelfError && <Alert kind="error">{shelfError}</Alert>}
        </Modal>
      )}

      {shelfToDelete && (
        <ConfirmDialog
          title={`Delete ${shelfToDelete.name}?`}
          message="This empty shelf will be removed from the list."
          variant="destructive"
          confirmLabel="Delete"
          onClose={() => setShelfToDelete(null)}
          onConfirm={() => removeShelf()}
        />
      )}
    </div>
  );
}
