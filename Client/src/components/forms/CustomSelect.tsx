import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { getModalStack, MODAL_BASE_Z_INDEX, MODAL_Z_STEP } from "@/components/ui/modalStack";
import "./CustomSelect.css";

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface CustomSelectProps {
  label?: string;
  ariaLabel?: string;
  value: string | number;
  options?: CustomSelectOption[];
  children?: ReactNode;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string | null;
  hint?: string;
  name?: string;
  className?: string;
  style?: CSSProperties;
  onChange: (value: string) => void;
  id?: string;
}

interface PanelPos {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: "bottom" | "top";
  sheet: boolean;
}

function extractOptionsFromChildren(children: ReactNode): CustomSelectOption[] {
  const result: CustomSelectOption[] = [];
  const visit = (nodes: ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      const el = child as ReactElement<{ value?: unknown; disabled?: boolean; children?: ReactNode }>;
      if (el.type === Fragment) {
        visit(el.props.children);
        return;
      }
      if (el.type === "option") {
        const label = Children.toArray(el.props.children)
          .map((part) => (part == null ? "" : String(part)))
          .join("");
        const val = el.props.value !== undefined ? String(el.props.value) : label;
        result.push({
          value: val,
          label,
          disabled: Boolean(el.props.disabled),
        });
      }
    });
  };
  visit(children);
  return result;
}

/**
 * Accessible custom dropdown matching PRESTAR's cream & forest-green inputs.
 * Portaled to document.body so parent overflow:hidden cards and modals never clip the menu.
 */
export default function CustomSelect({
  label,
  ariaLabel,
  value,
  options: optionsProp,
  children,
  placeholder = "Select…",
  required = false,
  disabled = false,
  error,
  hint,
  name,
  className = "",
  style,
  onChange,
  id,
}: CustomSelectProps) {
  const autoId = useId();
  const triggerId = id ?? `${autoId}-trigger`;
  const labelId = `${autoId}-label`;
  const listboxId = `${autoId}-listbox`;
  const errorId = `${autoId}-error`;
  const hintId = `${autoId}-hint`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [searchQuery, setSearchQuery] = useState("");
  const [pos, setPos] = useState<PanelPos | null>(null);

  const stringValue = String(value ?? "");

  const options = useMemo<CustomSelectOption[]>(() => {
    if (optionsProp) return optionsProp;
    return extractOptionsFromChildren(children);
  }, [optionsProp, children]);

  const isSearchable = options.length > 8;

  const filteredOptions = useMemo(() => {
    if (!isSearchable || !searchQuery.trim()) return options;
    const q = searchQuery.trim().toLowerCase();
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, isSearchable, searchQuery]);

  const selectedOption = options.find((o) => o.value === stringValue) ?? null;
  const isPlaceholder = !selectedOption || (selectedOption.value === "" && !label && placeholder === "Select…" ? false : selectedOption.value === "" && Boolean(label));

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    if (window.innerWidth <= 560) {
      setPos({
        top: 0,
        left: 0,
        width: window.innerWidth,
        maxHeight: Math.round(window.innerHeight * 0.68),
        placement: "bottom",
        sheet: true,
      });
      return;
    }
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const margin = 12;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const flipUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const available = Math.max(140, Math.min(300, flipUp ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - margin - width));

    setPos({
      top: flipUp ? rect.top - gap : rect.bottom + gap,
      left,
      width,
      maxHeight: available,
      placement: flipUp ? "top" : "bottom",
      sheet: false,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition, filteredOptions.length]);

  useEffect(() => {
    if (!open) {
      setSearchQuery("");
      return;
    }
    if (isSearchable) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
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
    const onCaptureKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onCaptureKeyDown, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onCaptureKeyDown, true);
    };
  }, [open, computePosition, isSearchable]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  useEffect(() => {
    return () => {
      if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
    };
  }, []);

  const findNextEnabled = (list: CustomSelectOption[], start: number, dir: 1 | -1): number => {
    if (list.length === 0) return -1;
    for (let step = 0; step < list.length; step++) {
      const idx = (start + step * dir + list.length) % list.length;
      if (!list[idx].disabled) return idx;
    }
    return -1;
  };

  const openMenu = (initialIndex?: number) => {
    if (disabled || options.length === 0) return;
    setOpen(true);
    const selIdx = options.findIndex((o) => o.value === stringValue && !o.disabled);
    const nextIdx = initialIndex !== undefined
      ? initialIndex
      : selIdx >= 0
        ? selIdx
        : findNextEnabled(options, 0, 1);
    setActiveIndex(nextIdx);
  };

  const selectOption = (opt: CustomSelectOption | undefined) => {
    if (!opt || opt.disabled) return;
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
    const match = ordered.find((o) => !o.disabled && o.label.toLowerCase().startsWith(query))
      ?? ordered.find((o) => !o.disabled && o.label.toLowerCase().includes(query));
    if (match) {
      const idx = options.indexOf(match);
      if (!open) {
        openMenu(idx);
      } else {
        setActiveIndex(idx);
      }
    }
  };

  const handleListKeyNav = (e: KeyboardEvent<HTMLElement>, list: CustomSelectOption[]) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setActiveIndex((prev) => findNextEnabled(list, prev + 1, 1));
      }
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu(findNextEnabled(list, list.length - 1, -1));
      } else {
        setActiveIndex((prev) => findNextEnabled(list, prev <= 0 ? list.length - 1 : prev - 1, -1));
      }
      return true;
    }
    if (e.key === "Home" && open) {
      e.preventDefault();
      setActiveIndex(findNextEnabled(list, 0, 1));
      return true;
    }
    if (e.key === "End" && open) {
      e.preventDefault();
      setActiveIndex(findNextEnabled(list, list.length - 1, -1));
      return true;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0 && list[activeIndex]) {
        selectOption(list[activeIndex]);
      }
      return true;
    }
    if (e.key === "Tab" && open) {
      setOpen(false);
      return true;
    }
    return false;
  };

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (handleListKeyNav(e, filteredOptions)) return;
    if (e.key === " ") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else if (activeIndex >= 0 && filteredOptions[activeIndex]) {
        selectOption(filteredOptions[activeIndex]);
      }
      return;
    }
    if (!isSearchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      handleTypeSearch(e.key);
    }
  };

  const activeOptionId = open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  const menuZIndex = MODAL_BASE_Z_INDEX + (getModalStack().length + 1) * MODAL_Z_STEP + 5;

  const trigger = (
    <button
      ref={triggerRef}
      id={triggerId}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listboxId : undefined}
      aria-activedescendant={activeOptionId}
      aria-labelledby={label ? labelId : undefined}
      aria-label={!label ? ariaLabel : undefined}
      aria-required={required || undefined}
      aria-invalid={Boolean(error) || undefined}
      aria-describedby={describedBy}
      disabled={disabled}
      style={!label ? style : undefined}
      className={`custom-select__trigger${open ? " is-open" : ""}${isPlaceholder ? " is-placeholder" : ""}${error ? " is-invalid" : ""}${!label && className ? ` ${className}` : ""}`}
      onClick={() => (open ? setOpen(false) : openMenu())}
      onKeyDown={handleTriggerKeyDown}
    >
      <span className="custom-select__value">
        {selectedOption ? selectedOption.label : placeholder}
      </span>
      <ChevronDown className="custom-select__chevron" size={16} strokeWidth={2} aria-hidden="true" />
    </button>
  );

  const portal = open && pos && createPortal(
    <>
      {pos.sheet && (
        <div
          className="custom-select__sheet-backdrop"
          style={{ zIndex: menuZIndex - 1 }}
          onClick={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      )}
      <div
        ref={panelRef}
        id={listboxId}
        role="listbox"
        aria-labelledby={label ? labelId : undefined}
        aria-label={!label ? ariaLabel : undefined}
        className={`custom-select__panel${pos.sheet ? " custom-select__panel--sheet" : ` custom-select__panel--${pos.placement}`}`}
        style={
          pos.sheet
            ? { maxHeight: pos.maxHeight, zIndex: menuZIndex }
            : {
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxHeight: pos.maxHeight,
                zIndex: menuZIndex,
              }
        }
      >
        {isSearchable && (
          <div className="custom-select__search">
            <Search size={14} className="custom-select__search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className="custom-select__search-input"
              placeholder="Search…"
              aria-label={`Search ${label ?? ariaLabel ?? "options"}`}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(e) => {
                handleListKeyNav(e, filteredOptions);
              }}
            />
          </div>
        )}
        <div className="custom-select__options">
          {filteredOptions.length === 0 ? (
            <div className="custom-select__empty">No matching options</div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = opt.value === stringValue;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  ref={(node) => { optionRefs.current[idx] = node; }}
                  id={`${listboxId}-opt-${idx}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  disabled={opt.disabled}
                  aria-selected={isSelected}
                  className={`custom-select__option${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}`}
                  onMouseEnter={() => { if (!opt.disabled) setActiveIndex(idx); }}
                  onMouseDown={(e) => { e.preventDefault(); }}
                  onClick={() => selectOption(opt)}
                >
                  <span className="custom-select__option-label">{opt.label}</span>
                  {isSelected && <Check className="custom-select__check" size={15} strokeWidth={2.4} aria-hidden="true" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </>,
    document.body,
  );

  if (!label) {
    return (
      <>
        {name && <input type="hidden" name={name} value={stringValue} />}
        {trigger}
        {portal}
      </>
    );
  }

  return (
    <div className={`field custom-select-field${className ? ` ${className}` : ""}`} style={style}>
      <label id={labelId} htmlFor={triggerId} className="label">
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
      </label>
      {name && <input type="hidden" name={name} value={stringValue} />}
      {trigger}
      {error ? (
        <span id={errorId} className="field-err" role="alert">
          {error}
        </span>
      ) : (
        hint && (
          <span id={hintId} className="hint">
            {hint}
          </span>
        )
      )}
      {portal}
    </div>
  );
}
