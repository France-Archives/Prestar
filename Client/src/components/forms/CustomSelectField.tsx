import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Calendar, Check, ChevronDown, Clock } from "lucide-react";
import { getModalStack, MODAL_BASE_Z_INDEX, MODAL_Z_STEP } from "@/components/ui/modalStack";
import "./CustomSelectField.css";

export interface SelectOption<T = string | number> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export interface CustomSelectFieldProps<T extends string | number = string | number> {
  label?: ReactNode;
  labelIcon?: ReactNode;
  triggerIcon?: ReactNode;
  value: T;
  options?: SelectOption<T>[];
  onChange?: ((value: T) => void) | ((event: { target: { value: T; name?: string } }) => void);
  id?: string;
  name?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}

export default function CustomSelectField<T extends string | number = string | number>({
  label,
  labelIcon,
  triggerIcon,
  value,
  options: optionsProp,
  onChange,
  id: explicitId,
  name,
  error,
  hint,
  required,
  disabled = false,
  className = "",
  children,
}: CustomSelectFieldProps<T>) {
  const generatedId = useId();
  const baseId = explicitId ?? `field-${generatedId.replace(/:/g, "")}`;
  const labelId = `${baseId}-label`;
  const listboxId = `${baseId}-listbox`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 280,
  });

  // Parse options from props or <option> children
  const options: SelectOption<T>[] = (() => {
    if (optionsProp && optionsProp.length > 0) {
      return optionsProp;
    }
    const extracted: SelectOption<T>[] = [];
    Children.forEach(children, (child) => {
      if (isValidElement(child) && (child as ReactElement).type === "option") {
        const props = (child as ReactElement<{ value?: unknown; children?: unknown }>).props;
        const labelText = Array.isArray(props.children)
          ? props.children.map((part) => (part == null ? "" : String(part))).join("")
          : String(props.children ?? props.value);
        extracted.push({
          value: props.value as T,
          label: labelText,
        });
      }
    });
    return extracted;
  })();

  const selectedIndex = options.findIndex((opt) => String(opt.value) === String(value));
  const [focusedIndex, setFocusedIndex] = useState<number>(selectedIndex >= 0 ? selectedIndex : 0);

  // Sync focused index when value changes or menu opens
  useEffect(() => {
    if (selectedIndex >= 0) {
      setFocusedIndex(selectedIndex);
    }
  }, [selectedIndex, isOpen]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const estimatedHeight = Math.min(options.length * 44 + 16, 280);

    const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const top = flipUp
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : rect.bottom + 6;

    const left = Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8));
    const width = rect.width;
    const maxHeight = flipUp
      ? Math.min(spaceAbove - 16, 280)
      : Math.min(spaceBelow - 16, 280);

    setMenuStyle({
      top,
      left,
      width,
      maxHeight,
    });
  };

  // Open/close side effects (positioning, scroll/resize, outside click, escape capture)
  useEffect(() => {
    if (!isOpen) return;

    updatePosition();

    let resizeRaf = 0;
    const handleResize = () => {
      if (resizeRaf) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0;
        updatePosition();
      });
    };

    const handleScroll = (e: Event) => {
      // Don't close if scrolling inside the dropdown menu itself
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      setIsOpen(false);
    };

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    // Capture Escape at document level to ensure it closes menu only and stops modal closing
    const handleCaptureKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, { capture: true, passive: true });
    document.addEventListener("mousedown", handlePointerDown, true);
    document.addEventListener("touchstart", handlePointerDown, { capture: true, passive: true });
    document.addEventListener("keydown", handleCaptureKeyDown, true);

    return () => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll, true);
      document.removeEventListener("mousedown", handlePointerDown, true);
      document.removeEventListener("touchstart", handlePointerDown, true);
      document.removeEventListener("keydown", handleCaptureKeyDown, true);
    };
  }, [isOpen, options.length]);

  // Ensure active option is scrolled into view when focusedIndex changes
  useEffect(() => {
    if (!isOpen || focusedIndex < 0 || !menuRef.current) return;
    const optionElement = menuRef.current.querySelector<HTMLElement>(
      `#${listboxId}-opt-${focusedIndex}`,
    );
    optionElement?.scrollIntoView({ block: "nearest" });
  }, [focusedIndex, isOpen, listboxId]);

  const triggerChange = (newVal: T) => {
    if (!onChange) return;
    const syntheticEvent = {
      target: { value: newVal, name: name ?? "" },
      currentTarget: { value: newVal, name: name ?? "" },
    };
    try {
      (onChange as Function)(newVal, syntheticEvent);
    } catch {
      (onChange as Function)(syntheticEvent);
    }
  };

  const selectOption = (opt: SelectOption<T>) => {
    triggerChange(opt.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setIsOpen(false);
      return;
    }

    if (e.key === "Tab") {
      setIsOpen(false);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % options.length);
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + options.length) % options.length);
      return;
    }

    if (e.key === "Home") {
      e.preventDefault();
      setFocusedIndex(0);
      return;
    }

    if (e.key === "End") {
      e.preventDefault();
      setFocusedIndex(options.length - 1);
      return;
    }

    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (focusedIndex >= 0 && focusedIndex < options.length) {
        selectOption(options[focusedIndex]);
      }
      return;
    }

    // Optional Type-ahead support
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const char = e.key.toLowerCase();
      const matchIndex = options.findIndex((opt) =>
        opt.label.toLowerCase().startsWith(char),
      );
      if (matchIndex >= 0) {
        setFocusedIndex(matchIndex);
      }
    }
  };

  const selectedOption = options[selectedIndex];
  const displayLabel = selectedOption ? selectedOption.label : String(value ?? "");

  // Auto-detect clock icon for duration fields if not provided
  const resolvedLabelIcon = labelIcon ?? (
    typeof label === "string" && label.toLowerCase().includes("duration") ? (
      <Clock size={15} className="combobox-label__icon" aria-hidden="true" />
    ) : null
  );

  const resolvedTriggerIcon = triggerIcon ?? (
    <Calendar size={18} className="combobox-trigger__icon" aria-hidden="true" />
  );

  return (
    <div className={`combobox-field ${className}`.trim()}>
      {label && (
        <label id={labelId} htmlFor={baseId} className="combobox-label">
          {resolvedLabelIcon}
          <span>{label}</span>
          {required && <span className="req" aria-hidden="true"> *</span>}
        </label>
      )}

      <button
        ref={triggerRef}
        type="button"
        id={baseId}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-labelledby={label ? labelId : undefined}
        aria-activedescendant={isOpen && focusedIndex >= 0 ? `${listboxId}-opt-${focusedIndex}` : undefined}
        aria-invalid={Boolean(error)}
        disabled={disabled}
        className={`combobox-trigger${isOpen ? " is-open" : ""}`}
        onClick={() => {
          if (!disabled) {
            setIsOpen((prev) => !prev);
          }
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="combobox-trigger__left">
          {resolvedTriggerIcon}
          <span className="combobox-trigger__text">{displayLabel}</span>
        </span>
        <ChevronDown size={18} className="combobox-trigger__chevron" aria-hidden="true" />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-labelledby={label ? labelId : undefined}
            className="combobox-menu"
            style={{
              top: `${menuStyle.top}px`,
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              zIndex: MODAL_BASE_Z_INDEX + (getModalStack().length + 1) * MODAL_Z_STEP + 5,
            }}
          >
            {options.map((opt, index) => {
              const isSelected = String(opt.value) === String(value);
              const isActive = index === focusedIndex;
              const optionIcon = opt.icon ?? (
                <Clock size={16} className="combobox-option__icon" aria-hidden="true" />
              );

              return (
                <div
                  key={`${opt.value}-${index}`}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`combobox-option${isSelected ? " is-selected" : ""}${
                    isActive ? " is-active" : ""
                  }`}
                  onClick={() => selectOption(opt)}
                  onMouseEnter={() => setFocusedIndex(index)}
                >
                  <span className="combobox-option__left">
                    {optionIcon}
                    <span>{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check size={16} className="combobox-option__check" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>,
          document.body,
        )}

      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}
