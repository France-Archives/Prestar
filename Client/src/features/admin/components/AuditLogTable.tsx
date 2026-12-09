import { useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  Calendar,
  ChevronDown,
  ClipboardCheck,
  FileCheck,
  Heart,
  Receipt,
  UserCog,
} from "lucide-react";
import Button from "@/components/common/Button";
import DataTable, { type Column } from "@/components/data-display/DataTable";
import StatusBadge from "@/components/data-display/StatusBadge";
import Modal from "@/components/ui/Modal";
import type { AuditLog } from "@/types";
import { formatDateTime } from "@/utils/formatDate";
import {
  auditIconKind,
  groupAuditLogs,
  readableAuditActivity,
  redactSensitiveAuditData,
  type AuditIconKind,
  type GroupedAuditLog,
} from "../utils/auditLogDisplay";

function ActivityIcon({ kind }: { kind: AuditIconKind }) {
  const props = { size: 15, strokeWidth: 2, "aria-hidden": true as const };
  switch (kind) {
    case "fine": return <Receipt {...props} />;
    case "book": return <BookOpen {...props} />;
    case "request": return <ClipboardCheck {...props} />;
    case "cor": return <FileCheck {...props} />;
    case "user": return <UserCog {...props} />;
    case "preference": return <Heart {...props} />;
    case "term": return <Calendar {...props} />;
    default: return <Activity {...props} />;
  }
}

function AuditValuesBlock({ label, values }: { label: string; values: Record<string, unknown> | null }) {
  const safe = redactSensitiveAuditData(values);
  return (
    <div className="audit-modal__diff-box">
      <h4 className="audit-modal__diff-title">{label}</h4>
      {safe ? (
        <dl className="audit-modal__kv-list">
          {Object.entries(safe).map(([key, val]) => (
            <div key={key} className="audit-modal__kv-row">
              <dt>{key}</dt>
              <dd>{val === null || val === undefined ? "—" : typeof val === "object" ? JSON.stringify(val) : String(val)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="subtle audit-modal__empty">None recorded</p>
      )}
    </div>
  );
}

function AuditEntryDetail({ entry }: { entry: AuditLog }) {
  return (
    <div className="audit-modal__entry-detail">
      <dl className="audit-modal__meta-grid">
        <div>
          <dt>Raw action</dt>
          <dd><code>{entry.rawAction ?? entry.action}</code></dd>
        </div>
        <div>
          <dt>Entity</dt>
          <dd><code>{entry.entityTable ?? entry.entityType}</code></dd>
        </div>
        <div>
          <dt>Record ID</dt>
          <dd>{entry.entityId ?? "—"}</dd>
        </div>
        <div>
          <dt>Audit ID</dt>
          <dd>#{entry.auditId ?? entry.id}</dd>
        </div>
      </dl>
      <div className="audit-modal__diff-grid">
        <AuditValuesBlock label="Old values" values={entry.oldValues ?? null} />
        <AuditValuesBlock label="New values" values={entry.newValues ?? null} />
      </div>
    </div>
  );
}

// Rows are already one server page (pageSize 100 disables the table's own paging).
export default function AuditLogTable({ rows }: { rows: AuditLog[] }) {
  const [selected, setSelected] = useState<GroupedAuditLog | null>(null);
  const grouped = useMemo(() => groupAuditLogs(rows), [rows]);

  const columns: Column<GroupedAuditLog>[] = [
    {
      key: "createdAt",
      header: "When",
      className: "audit-when-cell",
      render: (g) => <span className="audit-when">{formatDateTime(g.primary.createdAt)}</span>,
    },
    {
      key: "who",
      header: "Who",
      mobilePrimary: true,
      render: (g) => (
        <div className="audit-who">
          <strong>{g.primary.actorName}</strong>
          <StatusBadge status={g.primary.actorRole} />
        </div>
      ),
    },
    {
      key: "activity",
      header: "Activity",
      className: "audit-activity-cell",
      render: (g) => (
        <div className="audit-activity">
          <span className="audit-activity__icon">
            <ActivityIcon kind={auditIconKind(g.primary)} />
          </span>
          <span className="audit-activity__text">{readableAuditActivity(g.primary)}</span>
          {g.count > 1 && (
            <span className="audit-activity__count" title={`${g.count} matching entries in the same minute`}>
              ×{g.count}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "View",
      render: (g) => (
        <div className="table-actions">
          <Button variant="secondary" size="sm" onClick={() => setSelected(g)}>
            View
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={grouped}
        rowKey={(g) => g.id}
        empty="No audit entries match."
        pageSize={100}
      />

      {selected && (
        <Modal
          title={readableAuditActivity(selected.primary)}
          subtitle={`${selected.primary.actorName} · ${formatDateTime(selected.primary.createdAt)}`}
          size="md"
          onClose={() => setSelected(null)}
          footer={
            <Button variant="ghost" onClick={() => setSelected(null)}>
              Close
            </Button>
          }
        >
          <div className="audit-modal">
            <div className="audit-modal__actor-bar">
              <span className="audit-modal__actor-name">{selected.primary.actorName}</span>
              <StatusBadge status={selected.primary.actorRole} />
              {selected.count > 1 && (
                <span className="audit-activity__count">×{selected.count} events in this minute</span>
              )}
            </div>

            {selected.count === 1 ? (
              <AuditEntryDetail entry={selected.primary} />
            ) : (
              <div className="audit-modal__group-list">
                {selected.entries.map((entry, idx) => (
                  <details key={entry.id} className="audit-modal__group-item" open={idx === 0}>
                    <summary className="audit-modal__group-summary">
                      <span>
                        <strong>Event {idx + 1}</strong> · Audit #{entry.auditId ?? entry.id} · {formatDateTime(entry.createdAt)}
                      </span>
                      <ChevronDown size={15} aria-hidden="true" />
                    </summary>
                    <AuditEntryDetail entry={entry} />
                  </details>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
