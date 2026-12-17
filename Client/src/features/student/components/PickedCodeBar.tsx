import { useState } from "react";
import { QrCode } from "lucide-react";
import Modal from "@/components/ui/Modal";
import LibraryCodeCard from "./LibraryCodeCard";

interface Props {
  kind: "requests" | "loans";
  /** The ticked books (2 or more). */
  books: { id: string; title: string }[];
  onClear: () => void;
}

/** Sticky bar for books ticked together: one QR for all of them, with the titles listed. */
export default function PickedCodeBar({ kind, books, onClear }: Props) {
  const [open, setOpen] = useState(false);
  if (books.length < 2) return null;
  return (
    <>
      <div className="req-pick-bar" role="region" aria-label="Books picked together">
        <span className="req-pick-bar__count">{books.length} books picked</span>
        <div className="req-pick-bar__actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
            <QrCode size={16} aria-hidden="true" />
            Show code for {books.length} books
          </button>
          <button type="button" className="btn btn-sm" onClick={onClear}>Clear</button>
        </div>
      </div>
      {open && (
        <Modal
          title="Your library code"
          subtitle={`For ${books.length} books. Show this at the library desk.`}
          onClose={() => setOpen(false)}
          size="sm"
          centered
          className="desk-code-dialog"
        >
          <LibraryCodeCard kind={kind} ids={books.map((b) => b.id)} />
          <ul className="req-pick-list">
            {books.map((b) => <li key={b.id}>{b.title}</li>)}
          </ul>
        </Modal>
      )}
    </>
  );
}
