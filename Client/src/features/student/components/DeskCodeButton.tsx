import { useState } from "react";
import { QrCode } from "lucide-react";
import Modal from "@/components/ui/Modal";
import LibraryCodeCard from "./LibraryCodeCard";

interface DeskCodeButtonProps {
  /** What the student is about to do at the desk, e.g. "pick up Animal Farm". */
  purpose?: string;
  label?: string;
  className?: string;
}

/**
 * Opens the student's library code (QR + short code) for the desk.
 * One code per student, renewed every 5 minutes: the librarian scans it to see all of the
 * student's pickups and returns, then scans each book's copy code.
 */
export default function DeskCodeButton({ purpose, label = "Show library code", className = "btn btn-primary btn-sm" }: DeskCodeButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <QrCode size={16} aria-hidden="true" />
        {label}
      </button>
      {open && (
        <Modal title="Your library code" onClose={() => setOpen(false)} size="confirm">
          <p className="subtle desk-code__note">
            {purpose ? `Show this at the library desk to ${purpose}.` : "Show this at the library desk to pick up or return books."}{" "}
            It renews every few minutes, so open it when you reach the desk.
          </p>
          <LibraryCodeCard plain />
        </Modal>
      )}
    </>
  );
}
