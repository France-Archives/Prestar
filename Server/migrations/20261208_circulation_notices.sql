-- Server/migrations/20261208_circulation_notices.sql
-- 1. Reservations remember the loan length the student asked for, so the request created when
--    a copy is offered uses it (legacy rows stay NULL and fall back to DEFAULT_LOAN_DAYS).
-- 2. (Superseded) Due-soon and overdue notice uniqueness now lives in 20261213_due_soon_per_due_date.sql.
BEGIN;

ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS requested_days SMALLINT
  CHECK (requested_days IS NULL OR requested_days > 0);

COMMIT;
