import { useMemo } from "react";
import type { Interest, UUID } from "@/types";
import { BookOpen, Check } from "lucide-react";

interface Props {
  interests: Interest[];
  selected: UUID[];
  onChange: (ids: UUID[]) => void;
  max?: number;
}

export default function InterestSelector({ interests, selected, onChange, max }: Props) {
  const sorted = useMemo(
    () => [...interests].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [interests],
  );

  const toggle = (id: UUID) => {
    if (selected.includes(id)) onChange(selected.filter((x) => x !== id));
    else if (max === undefined || selected.length < max) onChange([...selected, id]);
  };

  return (
    <div className="interest-selector" role="group" aria-label="Reading interests">
      {sorted.map((i) => {
        const on = selected.includes(i.id);
        const locked = max !== undefined && !on && selected.length >= max;
        return (
          <button
            key={i.id}
            type="button"
            aria-pressed={on}
            disabled={locked}
            className={`interest-chip${on ? " is-selected" : ""}`}
            title={i.name}
            onClick={() => toggle(i.id)}
          >
            <BookOpen className="interest-chip__icon" size={16} strokeWidth={2} aria-hidden="true" />
            <span className="interest-chip__label">{i.name}</span>
            {on && <Check className="interest-chip__check" size={15} strokeWidth={2.5} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}