import { Calendar, RotateCcw } from "lucide-react";
import CustomSelect from "@/components/forms/CustomSelect";
import type { DateRange, ReportGroup, ReportPreset } from "../utils/reportsModel";

const PRESETS: { key: ReportPreset; label: string }[] = [
  { key: "last7", label: "Last 7 days" },
  { key: "last30", label: "Last 30 days" },
  { key: "thisMonth", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "thisQuarter", label: "This quarter" },
  { key: "thisYear", label: "This year" },
  { key: "custom", label: "Custom range" },
];

const GROUPS: { key: ReportGroup; label: string; minimumDays: number }[] = [
  { key: "daily", label: "Daily", minimumDays: 1 },
  { key: "weekly", label: "Weekly", minimumDays: 7 },
  { key: "monthly", label: "Monthly", minimumDays: 31 },
  { key: "yearly", label: "Yearly", minimumDays: 365 },
];

interface Props {
  range: DateRange;
  preset: ReportPreset;
  group: ReportGroup;
  onRangeChange: (range: DateRange) => void;
  onPresetChange: (preset: ReportPreset) => void;
  onGroupChange: (group: ReportGroup) => void;
  canClear: boolean;
  rangeError: string | null;
  rangeDays: number;
}

export default function ReportsFilters({
  range,
  preset,
  group,
  onRangeChange,
  onPresetChange,
  onGroupChange,
  canClear,
  rangeError,
  rangeDays,
}: Props) {
  return (
    <section className="reports-filters" aria-label="Report filters">
      <div className="reports-filters__bar">
        <div className="reports-filters__field">
          <span className="reports-filters__label">
            <Calendar size={14} aria-hidden="true" />
            <span>Period</span>
          </span>
          <CustomSelect
            className="reports-filters__select"
            ariaLabel="Report period"
            value={preset}
            onChange={(next) => onPresetChange(next as ReportPreset)}
          >
            {PRESETS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </CustomSelect>
        </div>

        {preset === "custom" && (
          <div className="reports-filters__dates">
            <label className="reports-filters__field">
              <span className="reports-filters__label">From</span>
              <input
                type="date"
                className="input reports-filters__date-input"
                value={range.from}
                aria-invalid={!!rangeError}
                aria-describedby={rangeError ? "reports-range-error" : undefined}
                onChange={(event) => onRangeChange({ ...range, from: event.target.value })}
              />
            </label>
            <label className="reports-filters__field">
              <span className="reports-filters__label">To</span>
              <input
                type="date"
                className="input reports-filters__date-input"
                value={range.to}
                aria-invalid={!!rangeError}
                aria-describedby={rangeError ? "reports-range-error" : undefined}
                onChange={(event) => onRangeChange({ ...range, to: event.target.value })}
              />
            </label>
          </div>
        )}

        <div className="reports-filters__group">
          <span className="reports-filters__label" id="reports-group-label">Group by</span>
          <div role="group" aria-labelledby="reports-group-label" className="reports-filters__segments">
            {GROUPS.map(({ key, label, minimumDays }) => {
              const disabled = rangeDays < minimumDays;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={group === key}
                  aria-label={disabled ? `${label} grouping unavailable for ranges under ${minimumDays} days` : label}
                  title={disabled ? `Choose a range of at least ${minimumDays} days to group by ${label.toLowerCase()}.` : undefined}
                  disabled={disabled}
                  className={group === key ? "is-active" : ""}
                  onClick={() => onGroupChange(key)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {canClear && (
          <button
            type="button"
            className="reports-filters__reset"
            onClick={() => onPresetChange("last30")}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </div>
      {rangeError && (
        <p className="reports-filters__error" id="reports-range-error" role="alert">
          {rangeError}
        </p>
      )}
    </section>
  );
}
