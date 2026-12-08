import { type KeyboardEvent, useRef } from "react";

interface TabItem<K extends string> {
  key: K;
  label: string;
  count?: number;
}

interface TabsProps<K extends string> {
  tabs: TabItem<K>[];
  active: K;
  onChange: (key: K) => void;
  ariaLabel?: string;
  idPrefix?: string;
  variant?: "tabs" | "pills";
}

export default function Tabs<K extends string>({
  tabs,
  active,
  onChange,
  ariaLabel,
  idPrefix,
  variant = "tabs",
}: TabsProps<K>) {
  const tablistRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let targetIndex = -1;
    if (e.key === "ArrowRight") {
      targetIndex = (currentIndex + 1) % tabs.length;
    } else if (e.key === "ArrowLeft") {
      targetIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (e.key === "Home") {
      targetIndex = 0;
    } else if (e.key === "End") {
      targetIndex = tabs.length - 1;
    }

    if (targetIndex >= 0) {
      e.preventDefault();
      const targetTab = tabs[targetIndex];
      if (targetTab) {
        onChange(targetTab.key);
        const buttons = tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        buttons?.[targetIndex]?.focus();
      }
    }
  };

  const isPills = variant === "pills";

  return (
    <div className={isPills ? "tabs-pills" : "tabs"} role="tablist" aria-label={ariaLabel} ref={tablistRef}>
      {tabs.map((t, idx) => {
        const isSelected = active === t.key;
        const tabId = idPrefix ? `${idPrefix}-tab-${t.key}` : undefined;
        const panelId = idPrefix ? `${idPrefix}-panel-${t.key}` : undefined;
        return (
          <button
            key={t.key}
            id={tabId}
            type="button"
            role="tab"
            aria-controls={panelId}
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            className={`${isPills ? "tab-pill" : "tab"}${isSelected ? " is-active" : ""}`}
            onClick={() => onChange(t.key)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {t.label}
            {t.count !== undefined && <span className="count">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}