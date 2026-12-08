import { useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import Button from "@/components/common/Button";
import EmptyState from "@/components/feedback/EmptyState";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import Modal from "@/components/ui/Modal";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import * as authService from "@/services/authService";
import type { UUID } from "@/types";
import { interestUpdateError } from "../interestErrors";
import InterestSelector from "./InterestSelector";

interface Props {
  mode: "first-login" | "edit";
  initialSelection?: UUID[];
  onClose: () => void;
}

export default function InterestsPicker({ mode, initialSelection = [], onClose }: Props) {
  const toast = useToast();
  const { updateInterests } = useAuth();
  const options = useAsync(() => authService.listInterestOptions(), []);
  const [selected, setSelected] = useState<UUID[]>(initialSelection);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const submitting = useRef(false);
  const required = mode === "first-login";

  const filteredOptions = useMemo(() => {
    const list = options.data ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.name.toLowerCase().includes(q));
  }, [options.data, query]);

  const save = async () => {
    if (selected.length === 0 || submitting.current || !options.data?.length) return;
    submitting.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await updateInterests({ interestIds: selected });
      toast.success(mode === "first-login" ? "Interests saved. Welcome!" : "Interests updated.");
      onClose();
    } catch (error) {
      setSaveError(interestUpdateError(error));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const title = required ? "What do you like to read?" : "Edit your interests";
  const footer = (
    <div className="interests-picker__actions">
      <div className="interests-picker__footer-meta">
        <span className="interests-picker__footer-count" aria-live="polite">
          {selected.length} selected
        </span>
      </div>
      <div className="interests-picker__footer-actions">
        {!required && <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>}
        <Button
          block={required}
          data-modal-focus="confirm"
          onClick={() => void save()}
          loading={saving}
          disabled={saving || selected.length === 0 || options.loading || !options.data?.length}
        >
          {required ? "Continue" : "Save interests"}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      title={title}
      subtitle="You can select multiple topics."
      onClose={required ? () => undefined : onClose}
      footer={footer}
      className={`interests-picker${required ? " interests-picker--required" : ""}`}
      closeBlocked={required || saving}
      initialFocus="confirm"
    >
      {options.loading ? (
        <div className="interest-selector-skeleton" role="status" aria-label="Loading reading categories">
          <LoadingState rows={4} />
        </div>
      ) : options.error ? (
        <ErrorState message={options.error} onRetry={() => void options.reload()} />
      ) : !options.data?.length ? (
        <EmptyState title="No categories yet" text="There are no reading categories to choose from yet." />
      ) : (
        <>
          <div className="interests-picker__search">
            <Search className="interests-picker__search-icon" size={16} aria-hidden="true" />
            <input
              type="search"
              className="input interests-picker__search-input"
              placeholder="Search topics"
              aria-label="Search topics"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="interest-selector-scroll">
            {filteredOptions.length === 0 ? (
              <p className="interests-picker__empty">No topics match &ldquo;{query.trim()}&rdquo;.</p>
            ) : (
              <InterestSelector interests={filteredOptions} selected={selected} onChange={setSelected} />
            )}
          </div>
        </>
      )}
      {saveError && <Alert kind="error">{saveError}</Alert>}
    </Modal>
  );
}
