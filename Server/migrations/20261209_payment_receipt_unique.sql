-- Server/migrations/20261209_payment_receipt_unique.sql
-- A receipt number identifies one payment. The service trims it before saving and checks
-- for an existing one, but two simultaneous payments could both pass that check.
-- Unique on the trimmed value (matching the service), case kept as entered.
-- Existing duplicates are not changed: the migration stops and lists them so they can be
-- corrected by hand, then re-run. Re-runnable.
BEGIN;

DO $$
DECLARE
  dupes TEXT;
BEGIN
  SELECT string_agg(format('%L (payment_ids %s)', receipt, ids), '; ')
    INTO dupes
    FROM (
      SELECT btrim(receipt_no) AS receipt, string_agg(payment_id::text, ', ' ORDER BY payment_id) AS ids
        FROM public.payments
       WHERE receipt_no IS NOT NULL AND btrim(receipt_no) <> ''
       GROUP BY btrim(receipt_no)
      HAVING COUNT(*) > 1
    ) d;
  IF dupes IS NOT NULL THEN
    RAISE EXCEPTION 'payments.receipt_no has duplicates; fix them, then re-run: %', dupes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_receipt_no
  ON public.payments (btrim(receipt_no))
  WHERE receipt_no IS NOT NULL AND btrim(receipt_no) <> '';

COMMIT;
