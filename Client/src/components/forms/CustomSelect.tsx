import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import "./CustomSelect.css";

export interface CustomSelectOption {
  value: string;
  label: string;
}

export interface CustomSelectProps {
  label: string;
  value: string;
  options: CustomSelectOption[];
  placeholder: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  onChange: (value: string) => void;
  id?: string;
}

interface PanelPos {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: "bottom" | "top";
}

/**
 * Accessible custom dropdown matching PRESTAR's cream & forest-green inputs.
 * Portaled to document.body so parent overflow:hidden cards never clip the menu.
 */
export default function CustomSelect({
  label,
  value,
  options,
  placeholder,
  required = false,
  disabled = false,
  error,
  onChange,
  id,
}: CustomSelectProps) {
  const autoId = useId();
  const triggerId = id ?? `${autoId}-trigger`;
  const labelId = `${autoId}-label`;
  const listboxId = `${autoId}-listbox`;
  const errorId = `${autoId}-error`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [pos, setPos] = useState<PanelPos | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const margin = 12;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const flipUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const available = Math.max(120, Math.min(260, flipUp ? spaceAbove : spaceBelow));
    const width = Math.min(rect.width, window.innerWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - margin - width));

    setPos({
      top: flipUp ? rect.top - gap : rect.bottom + gap,
      left,
      width,
      maxHeight: available,
      placement: flipUp ? "top" : "bottom",
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition, options.length]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => computePosition();
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) return;
      computePosition();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, computePosition]);

  // Close if disabled becomes true
  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  useEffect(() => {
    return () => {
      if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
    };
  }, []);

  const openMenu = (initialIndex?: number) => {
    if (disabled || options.length === 0) return;
    setOpen(true);
    setActiveIndex(initialIndex !== undefined ? initialIndex : selectedIndex >= 0 ? selectedIndex : 0);
  };

  const selectIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTypeSearch = (char: string) => {
    if (options.length === 0) return;
    if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
    typeBufferRef.current += char.toLowerCase();
    typeTimerRef.current = window.setTimeout(() => {
      typeBufferRef.current = "";
    }, 650);

    const query = typeBufferRef.current;
    const start = open && activeIndex >= 0 ? activeIndex : 0;
    const ordered = [...options.slice(start), ...options.slice(0, start)];
    const match = ordered.find((o) => o.label.toLowerCase().startsWith(query))
      ?? ordered.find((o) => o.label.toLowerCase().includes(query));
    if (match) {
      const idx = options.indexOf(match);
      if (!open) {
        openMenu(idx);
      } else {
        setActiveIndex(idx);
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        openMenu(selectedIndex >= 0 ? selectedIndex : 0);
      } else if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu(selectedIndex >= 0 ? selectedIndex : options.length - 1);
      } else if (options.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
      }
      return;
    }

    if (e.key === "Home" && open) {
      e.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (e.key === "End" && open) {
      e.preventDefault();
      setActiveIndex(options.length - 1);
      return;
    }

    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0) {
        selectIndex(activeIndex);
      }
      return;
    }

    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (e.key === "Tab" && open) {
      setOpen(false);
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      handleTypeSearch(e.key);
    }
  };

  const activeOptionId = open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div className="field custom-select-field">
      <label id={labelId} htmlFor={triggerId} className="label">
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
      </label>

      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={activeOptionId}
        aria-labelledby={labelId}
        aria-required={required || undefined}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        disabled={disabled}
        className={`custom-select__trigger${open ? " is-open" : ""}${!selectedOption ? " is-placeholder" : ""}${error ? " is-invalid" : ""}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="custom-select__value">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown className="custom-select__chevron" size={16} strokeWidth={2} aria-hidden="true" />
      </button>

      {error && (
        <span id={errorId} className="field-err" role="alert">
          {error}
        </span>
      )}

      {open && pos && createPortal(
        <div
          ref={panelRef}
          id={listboxId}
          role="listbox"
          aria-labelledby={labelId}
          className={`custom-select__panel custom-select__panel--${pos.placement}`}
          style={{
            top: pos.top,
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxHeight,
          }}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIndex;
            return (
              <button
                key={opt.value}
                ref={(node) => { optionRefs.current[idx] = node; }}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                className={`custom-select__option${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  // Prevent trigger blur before selection runs
                  e.preventDefault();
                }}
                onClick={() => selectIndex(idx)}
              >
                <span className="custom-select__option-label">{opt.label}</span>
                {isSelected && <Check className="custom-select__check" size={15} strokeWidth={2.4} aria-hidden="true" />}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
