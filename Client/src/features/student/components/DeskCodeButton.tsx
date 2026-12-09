import { useState } from "react";
import { QrCode, RefreshCw } from "lucide-react";
import Modal from "@/components/ui/Modal";
import LibraryCodeCard from "./LibraryCodeCard";

interface DeskCodeButtonProps {
  /** "requests": pickup code for a ready request; "loans": return code for an active loan. */
  kind: "requests" | "loans";
  id: string;
  bookTitle: string;
  label?: string;
  className?: string;
}

/** Opens the QR (plus its short code) for one book, renewed every 5 minutes. The librarian scans it to see just that book. */
export default function DeskCodeButton({ kind, id, bookTitle, label = "Show code", className = "btn btn-primary btn-sm" }: DeskCodeButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <QrCode size={16} aria-hidden="true" />
        {label}
      </button>
      {open && (
        <Modal
          title="Your library code"
          subtitle={`${kind === "requests" ? "Pick up" : "Return"} ${bookTitle}. Show this at the library desk.`}
          onClose={() => setOpen(false)}
          size="sm"
          centered
          className="desk-code-dialog"
        >
          <LibraryCodeCard kind={kind} ids={[id]} />
          <p className="desk-code__footer">
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refreshes every few minutes. Open it when you&apos;re at the desk.</span>
          </p>
        </Modal>
      )}
    </>
  );
}
