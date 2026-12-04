-- Server/migrations/20261208_circulation_notices.sql
-- 1. Reservations remember the loan length the student asked for, so the request created when
--    a copy is offered uses it (legacy rows stay NULL and fall back to DEFAULT_LOAN_DAYS).
-- 2. Due-soon and overdue notices are sent at most once per loan, even with several servers.
BEGIN;

ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS requested_days SMALLINT
  CHECK (requested_days IS NULL OR requested_days > 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_loan_notice
  ON public.notifications (type, related_entity_id)
  WHERE type IN ('DUE_SOON', 'LOAN_OVERDUE') AND related_entity_type = 'LOAN';

COMMIT;
