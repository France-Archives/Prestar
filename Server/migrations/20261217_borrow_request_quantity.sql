-- Add quantity (1..10) to borrow_requests and allow one request to reserve multiple copies.

ALTER TABLE public.borrow_requests
  ADD COLUMN IF NOT EXISTS quantity smallint NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'borrow_requests_quantity_check'
  ) THEN
    ALTER TABLE public.borrow_requests
      ADD CONSTRAINT borrow_requests_quantity_check CHECK (quantity >= 1 AND quantity <= 10);
  END IF;
END $$;

ALTER TABLE public.borrowed_books
  DROP CONSTRAINT IF EXISTS borrowed_books_request_id_key;

CREATE INDEX IF NOT EXISTS idx_borrowed_books_request_id
  ON public.borrowed_books (request_id);
