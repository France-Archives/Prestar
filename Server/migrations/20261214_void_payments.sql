-- Server/migrations/20261214_void_payments.sql
-- An admin can void a payment recorded by mistake: the row stays (status 'Voided' with who, when
-- and why) and its penalty goes back to Unpaid. Re-runnable.
BEGIN;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS voided_by BIGINT REFERENCES public.users(user_id),
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS void_reason TEXT;

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_payment_status_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_payment_status_check
  CHECK (payment_status IN ('Pending', 'Completed', 'Failed', 'Refunded', 'Voided'));

-- Existing rows are never Voided, so this holds for them.
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS chk_payments_voided_details;
ALTER TABLE public.payments ADD CONSTRAINT chk_payments_voided_details
  CHECK (payment_status <> 'Voided' OR (voided_by IS NOT NULL AND voided_at IS NOT NULL AND void_reason IS NOT NULL));

-- A voided payment must not keep its paper receipt number from being used for the correct payment.
-- Every existing receipt_no is already unique (payments_receipt_no_key), so the partial index builds.
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_receipt_no_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_receipt_no_not_voided
  ON public.payments (receipt_no) WHERE payment_status <> 'Voided';

COMMIT;
