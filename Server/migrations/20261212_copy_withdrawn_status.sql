-- Server/migrations/20261212_copy_withdrawn_status.sql
-- Staff can withdraw a copy permanently (the row and its loan history stay), so the copy
-- status CHECK gains 'Withdrawn'. Re-runnable: the constraint is dropped and re-added.
BEGIN;

ALTER TABLE public.book_copies DROP CONSTRAINT IF EXISTS chk_copy_status;
ALTER TABLE public.book_copies ADD CONSTRAINT chk_copy_status
  CHECK (status IN ('Available', 'Reserved', 'Borrowed', 'Maintenance', 'Lost', 'Withdrawn'));

COMMIT;
