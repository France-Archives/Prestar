-- Server/migrations/20261216_online_payments.sql
-- Online fine payment (Xendit): the fee the student paid on top of the fine, at most one open
-- (Pending) checkout per fine, and a Xendit session id that maps to exactly one payment. Re-runnable.
BEGIN;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS fee_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_pending_per_penalty
  ON public.payments (penalty_id) WHERE payment_status = 'Pending';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_transaction_reference
  ON public.payments (transaction_reference) WHERE transaction_reference IS NOT NULL;

COMMIT;
