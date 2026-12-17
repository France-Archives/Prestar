import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BookCopy,
  BookOpen,
  CalendarClock,
  Clock,
  CreditCard,
  LayoutGrid,
  Minus,
  PackageCheck,
  Percent,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  UserCog,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Button from "@/components/common/Button";
import Card from "@/components/ui/Card";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import { useToast } from "@/hooks/useToast";
import * as adminService from "@/services/adminService";
import type { Setting } from "@/types";
import { POLICY_SETTINGS } from "@/utils/constants";
import { describeError } from "@/utils/errors";
import { DEMO_TOOLS_KEY } from "@/utils/demoTools";

type SettingGroupKey = "borrowing" | "reservations" | "fines" | "accounts" | "other";

interface SettingDisplayMeta {
  name: string;
  description?: string;
  unit?: string;
  group: SettingGroupKey;
  icon: LucideIcon;
  step?: number;
}

const SETTING_DISPLAY: Record<string, SettingDisplayMeta> = {
  MAX_ACTIVE_COMMITMENTS: {
    name: "Active items per student",
    description: "Active loans, approved pickups, and reservations combined.",
    unit: "items",
    group: "borrowing",
    icon: BookOpen,
  },
  MAX_ACTIVE_SAME_TITLE: {
    name: "Copies of the same title",
    description: "Requests, loans, and reservations allowed for one book.",
    unit: "copies",
    group: "borrowing",
    icon: BookCopy,
  },
  RENEWAL_LIMIT: {
    name: "Renewals per loan",
    description: "Maximum times a student can renew the same loan.",
    unit: "renewals",
    group: "borrowing",
    icon: RefreshCw,
  },
  OVERDUE_GRACE_DAYS: {
    name: "Overdue grace period",
    description: "Days past due before borrowing and renewals are restricted.",
    unit: "days",
    group: "borrowing",
    icon: Clock,
  },
  DUE_SOON_DAYS: {
    name: "Due-soon reminder",
    description: "Days before due date to remind the student.",
    unit: "days",
    group: "borrowing",
    icon: Bell,
  },
  PICKUP_HOLD_DAYS: {
    name: "Pickup hold window",
    description: "Calendar days an approved request is held at the desk.",
    unit: "days",
    group: "reservations",
    icon: PackageCheck,
  },
  RESERVATION_HOLD_DAYS: {
    name: "Reservation offer window",
    description: "Calendar days an offered copy is held for the next student.",
    unit: "days",
    group: "reservations",
    icon: CalendarClock,
  },
  LOST_BOOK_FINE_DEFAULT: {
    name: "Default lost-book fine",
    description: "Charged when a lost book has no price recorded.",
    unit: "₱",
    group: "fines",
    icon: ShieldAlert,
    step: 50,
  },
  DAMAGE_FINE_MINOR: {
    name: "Minor damage fine",
    description: "Charged when a copy is returned with minor damage.",
    unit: "₱",
    group: "fines",
    icon: AlertTriangle,
    step: 25,
  },
  DAMAGE_FINE_MAJOR: {
    name: "Major damage fine",
    description: "Charged when a copy is returned with major damage.",
    unit: "₱",
    group: "fines",
    icon: AlertTriangle,
    step: 25,
  },
  ONLINE_FEE_PERCENT: {
    name: "Online payment fee (%)",
    description: "Percentage fee added when a fine is paid online.",
    unit: "%",
    group: "fines",
    icon: Percent,
  },
  ONLINE_FEE_FIXED: {
    name: "Online payment fixed fee",
    description: "Fixed amount added when a fine is paid online.",
    unit: "₱",
    group: "fines",
    icon: CreditCard,
  },
  DEMO_TOOLS: {
    name: "Demo tools",
    description: "Lets admins move a loan's due date on Loans and returns to demonstrate overdue and due-soon.",
    group: "other",
    icon: Wrench,
  },
};

const GROUP_META: { key: SettingGroupKey; label: string; icon: LucideIcon }[] = [
  { key: "borrowing", label: "Borrowing", icon: BookOpen },
  { key: "reservations", label: "Reservations", icon: CalendarClock },
  { key: "fines", label: "Fines", icon: Wallet },
  { key: "accounts", label: "Accounts", icon: UserCog },
  { key: "other", label: "Other", icon: SlidersHorizontal },
];

function fallbackDisplay(setting: Setting): SettingDisplayMeta {
  const upper = setting.key.toUpperCase();
  const group: SettingGroupKey = /(ACCOUNT|USER|LOGIN|LOCKOUT|SESSION|COR|STUDENT)/.test(upper)
    ? "accounts"
    : /(FINE|FEE|PAYMENT|PENALTY)/.test(upper)
      ? "fines"
      : /(RESERVATION|PICKUP|HOLD)/.test(upper)
        ? "reservations"
        : /(BORROW|LOAN|RENEW|OVERDUE|COMMITMENT|TITLE)/.test(upper)
          ? "borrowing"
          : "other";
  const words = setting.key.replace(/[_-]+/g, " ").trim().toLowerCase();
  const name = words ? words.charAt(0).toUpperCase() + words.slice(1) : setting.key;
  const icon = GROUP_META.find((g) => g.key === group)?.icon ?? SlidersHorizontal;
  return { name, description: setting.description, group, icon };
}

function getSettingDisplay(setting: Setting): SettingDisplayMeta {
  return SETTING_DISPLAY[setting.key] ?? fallbackDisplay(setting);
}

function validateNumberInput(raw: string, min?: number | null, max?: number | null): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Enter a value.";
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return "Enter a whole number.";
  if (min != null && parsed < min) return `Must be at least ${min.toLocaleString()}.`;
  if (max != null && parsed > max) return `Must be at most ${max.toLocaleString()}.`;
  return null;
}

// Edits one system_settings row. The server range-checks the value, audits the change and applies it at once.
export function SettingRow({ setting, onSaved }: { setting: Setting; onSaved: () => void }) {
  const toast = useToast();
  const policyMeta = POLICY_SETTINGS.find((p) => p.key === setting.key);
  const display = getSettingDisplay(setting);
  const isSwitch = setting.key === DEMO_TOOLS_KEY;
  const Icon = display.icon;
  const min = setting.min ?? policyMeta?.min;
  const max = setting.max ?? policyMeta?.max;
  const defaultValue = policyMeta?.defaultValue;
  const step = display.step ?? 1;

  const [value, setValue] = useState(String(setting.value));
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setValue(String(setting.value));
    setServerError(null);
  }, [setting.value]);

  const dirty = value !== String(setting.value);
  const isNonDefault = defaultValue !== undefined && String(setting.value) !== String(defaultValue);
  const rangeError = setting.valueType === "NUMBER" && dirty
    ? validateNumberInput(value, min, max)
    : null;
  const activeError = rangeError ?? serverError;

  const adjustStep = (delta: number) => {
    const current = Number(value);
    const base = Number.isFinite(current) ? current : Number(setting.value) || 0;
    let next = base + delta;
    if (min != null) next = Math.max(min, next);
    if (max != null) next = Math.min(max, next);
    setServerError(null);
    setValue(String(next));
  };

  const cancel = () => {
    setValue(String(setting.value));
    setServerError(null);
  };

  const save = () => {
    if (!dirty || busy || rangeError) return;
    setConfirming(true);
  };

  const update = async () => {
    setBusy(true);
    setServerError(null);
    try {
      const next = setting.valueType === "NUMBER"
        ? Number(value)
        : setting.valueType === "BOOLEAN"
          ? value === "true"
          : value;
      await adminService.updateSetting(setting.key, { value: next } as Parameters<typeof adminService.updateSetting>[1]);
      toast.success(`${display.name} saved.`);
      onSaved();
    } catch (e) {
      const message = describeError(e);
      setServerError(message);
      toast.error(message);
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const numericVal = Number(value);
  const canDecrement = setting.valueType === "NUMBER" && !busy && (min == null || (Number.isFinite(numericVal) && numericVal > min));
  const canIncrement = setting.valueType === "NUMBER" && !busy && (max == null || (Number.isFinite(numericVal) && numericVal < max));
  const unitText = display.unit ?? "";
  const description = display.description ?? setting.description;

  return (
    <div className={`setting-row${dirty ? " is-dirty" : ""}`}>
      <span className="setting-row__icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2} />
      </span>

      <div className="setting-row__info">
        <div className="setting-row__title-line">
          <strong className="setting-row__name">{display.name}</strong>
          {isNonDefault && <span className="badge badge-warn setting-row__changed">Changed</span>}
        </div>
        {description && <p className="subtle setting-row__desc">{description}</p>}
      </div>

      <div className="setting-row__hint-col">
        {!isSwitch && min != null && max != null && (
          <span className="subtle setting-row__hint">
            {min.toLocaleString()} to {max.toLocaleString()}
            {defaultValue !== undefined ? ` · default ${defaultValue.toLocaleString()}` : ""}
          </span>
        )}
      </div>

      <div className="setting-row__control">
        {isSwitch ? (
          <Button
            variant={value === "1" ? "primary" : "secondary"}
            size="sm"
            role="switch"
            aria-checked={value === "1"}
            aria-label={display.name}
            disabled={busy}
            onClick={() => setValue(value === "1" ? "0" : "1")}
          >
            {value === "1" ? "On" : "Off"}
          </Button>
        ) : setting.valueType === "NUMBER" ? (
          <div className={`setting-stepper${activeError ? " has-error" : ""}`}>
            <button
              type="button"
              className="setting-stepper__btn"
              onClick={() => adjustStep(-step)}
              disabled={!canDecrement}
              aria-label={`Decrease ${display.name}`}
            >
              <Minus size={14} aria-hidden="true" />
            </button>
            <input
              className="setting-stepper__input"
              aria-label={display.name}
              type="number"
              min={min ?? undefined}
              max={max ?? undefined}
              step={step}
              value={value}
              disabled={busy}
              aria-invalid={Boolean(activeError)}
              onChange={(e) => {
                setServerError(null);
                setValue(e.target.value);
              }}
            />
            <button
              type="button"
              className="setting-stepper__btn"
              onClick={() => adjustStep(step)}
              disabled={!canIncrement}
              aria-label={`Increase ${display.name}`}
            >
              <Plus size={14} aria-hidden="true" />
            </button>
            {unitText && <span className="setting-stepper__unit">{unitText}</span>}
          </div>
        ) : (
          <input
            className="input setting-text-input"
            aria-label={display.name}
            type="text"
            value={value}
            disabled={busy}
            onChange={(e) => {
              setServerError(null);
              setValue(e.target.value);
            }}
          />
        )}
        {activeError && (
          <p className="setting-row__error" role="alert">
            {activeError}
          </p>
        )}
      </div>

      <div className="setting-row__actions">
        {dirty && (
          <>
            <Button size="sm" onClick={save} disabled={Boolean(rangeError) || busy} loading={busy}>
              Save
            </Button>
            <Button variant="ghost" size="sm" onClick={cancel} disabled={busy}>
              Cancel
            </Button>
          </>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Save ${display.name}?`}
          message="This updates the setting immediately and records an audit entry."
          details={[
            { label: "Setting", value: display.name },
            { label: "Current value", value: unitText ? `${setting.value} ${unitText}` : String(setting.value) },
            { label: "New value", value: unitText ? `${value} ${unitText}` : value },
          ]}
          confirmLabel="Save setting"
          loading={busy}
          onClose={() => setConfirming(false)}
          onConfirm={update}
        />
      )}
    </div>
  );
}

export default function SystemSettingsForm({
  settings,
  onSaved,
  empty,
}: {
  settings: Setting[];
  onSaved: () => void;
  empty: string;
}) {
  const [activeGroup, setActiveGroup] = useState<"all" | SettingGroupKey>("all");

  const groups = useMemo(() => {
    const byGroup = new Map<SettingGroupKey, Setting[]>();
    for (const s of settings) {
      const g = getSettingDisplay(s).group;
      const list = byGroup.get(g) ?? [];
      list.push(s);
      byGroup.set(g, list);
    }
    return GROUP_META
      .map((meta) => ({ ...meta, items: byGroup.get(meta.key) ?? [] }))
      .filter((g) => g.items.length > 0);
  }, [settings]);

  if (settings.length === 0) return <p className="subtle">{empty}</p>;

  const visibleGroups = activeGroup === "all"
    ? groups
    : groups.filter((g) => g.key === activeGroup);

  return (
    <div className="settings-groups-wrap">
      {groups.length > 1 && (
        <nav className="settings-group-tabs" aria-label="Setting categories">
          <button
            type="button"
            className={`settings-group-tab${activeGroup === "all" ? " is-active" : ""}`}
            aria-pressed={activeGroup === "all"}
            onClick={() => setActiveGroup("all")}
          >
            <LayoutGrid size={14} aria-hidden="true" />
            <span>All</span>
            <span className="settings-group-tab__count">{settings.length}</span>
          </button>
          {groups.map(({ key, label, icon: Icon, items }) => (
            <button
              key={key}
              type="button"
              className={`settings-group-tab${activeGroup === key ? " is-active" : ""}`}
              aria-pressed={activeGroup === key}
              onClick={() => setActiveGroup(key)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
              <span className="settings-group-tab__count">{items.length}</span>
            </button>
          ))}
        </nav>
      )}

      <div className={`settings-groups-grid${visibleGroups.length === 1 ? " is-single" : ""}`}>
        {visibleGroups.map(({ key, label, icon: Icon, items }) => (
          <Card
            key={key}
            title={label}
            className="settings-group-card"
            actions={
              <span className="settings-group-card__badge" aria-hidden="true">
                <Icon size={15} strokeWidth={2} />
              </span>
            }
          >
            <div className="settings-group-list">
              {items.map((s) => (
                <SettingRow key={s.key} setting={s} onSaved={onSaved} />
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
