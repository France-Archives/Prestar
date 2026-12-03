-- Server/migrations/20261205_reservation_request_link.sql
-- Link the Approved borrow request created by the reservation queue to the reservation
-- that produced it, so closing the request closes exactly that reservation.
-- Nullable: ordinary requests and legacy rows have no reservation.
BEGIN;

ALTER TABLE public.borrow_requests ADD COLUMN IF NOT EXISTS reservation_id BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.borrow_requests'::regclass AND conname = 'fk_borrow_requests_reservation'
  ) THEN
    ALTER TABLE public.borrow_requests
      ADD CONSTRAINT fk_borrow_requests_reservation FOREIGN KEY (reservation_id)
      REFERENCES public.reservations(reservation_id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_borrow_requests_reservation_id
  ON public.borrow_requests (reservation_id) WHERE reservation_id IS NOT NULL;

COMMIT;
