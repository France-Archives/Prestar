import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { acquireScrollLock } from "@/utils/scrollLock";

interface ModalProps {
  title: string;
  subtitle?: string;
  headerIcon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  size?: "sm" | "md" | "lg" | "confirm" | "form" | "data";
  /** Optional centered layout used only for Profile photo and Library code modals. */
  centered?: boolean;
  className?: string;
  descriptionId?: string;
  role?: "dialog" | "alertdialog";
  initialFocus?: "cancel" | "confirm" | "dialog";
  closeBlocked?: boolean;
  /** Dim + blur backdrop with a pop-in animation (used by the book details popup). */
  cinema?: boolean;
}

function normalizeSize(size: ModalProps["size"], wide: boolean, isConfirm: boolean): "sm" | "md" | "lg" {
  if (size === "sm" || size === "confirm") return "sm";
  if (size === "lg" || size === "data") return "lg";
  if (size === "md" || size === "form") return "md";
  if (isConfirm) return "sm";
  return wide ? "lg" : "md";
}

export default function Modal({
  title,
  subtitle,
  headerIcon,
  onClose,
  children,
  footer,
  wide = false,
  size,
  centered = false,
  cinema = false,
  className = "",
  descriptionId,
  role = "dialog",
  initialFocus,
  closeBlocked = false,
}: ModalProps) {
  const titleId = useId();
  const isConfirm = className.split(" ").includes("confirm-dialog");
  const overlayClass = isConfirm ? " dialog-overlay--confirm" : "";
  const dialogSize = normalizeSize(size, wide, isConfirm);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closeBlockedRef = useRef(closeBlocked);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  onCloseRef.current = onClose;
  closeBlockedRef.current = closeBlocked;

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const getFocusable = () => [...(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? [])].filter((element) => {
      const style = window.getComputedStyle(element);
      return !element.closest("[hidden]") && style.visibility !== "hidden" && style.display !== "none";
    });
    const preferredFocus = initialFocus === "cancel" || initialFocus === "confirm"
      ? dialog?.querySelector<HTMLElement>(`[data-modal-focus="${initialFocus}"]:not([disabled])`)
      : dialog;
    (preferredFocus ?? dialog)?.focus();
    const onKey = (e: KeyboardEvent) => {
      const overlays = document.querySelectorAll(".dialog-overlay");
      if (overlays[overlays.length - 1] !== overlayRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (!closeBlockedRef.current) onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const releaseScrollLock = acquireScrollLock();
    return () => {
      document.removeEventListener("keydown", onKey);
      releaseScrollLock();
      previousFocusRef.current?.focus();
    };
  }, [initialFocus]);

  return createPortal(
    <div ref={overlayRef} className={`dialog-overlay${cinema ? " dialog-overlay-cinema" : ""}${overlayClass}`} onMouseDown={(e) => e.target === e.currentTarget && !closeBlocked && onClose()}>
      <div
        ref={dialogRef}
        className={`dialog dialog-size-${dialogSize}${centered ? " dialog--centered" : ""}${wide ? " dialog-wide" : ""}${cinema ? " dialog-cinema" : ""}${className ? ` ${className}` : ""}`}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
      >
        <div className="dialog-head">
          <div className="dialog-head__text">
            {headerIcon}
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="dialog-subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="link-btn" onClick={onClose} aria-label="Close dialog" disabled={closeBlocked}>
            ✕
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}