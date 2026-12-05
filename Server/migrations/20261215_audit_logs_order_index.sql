-- Server/migrations/20261215_audit_logs_order_index.sql
-- The audit-log page reads ORDER BY created_at DESC, audit_id DESC with LIMIT; this index lets
-- PostgreSQL read just that page instead of sorting every row. Re-runnable.
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at_audit_id ON public.audit_logs (created_at DESC, audit_id DESC);
