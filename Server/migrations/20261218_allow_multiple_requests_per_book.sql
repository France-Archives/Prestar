-- Allow a student to hold up to MAX_COPIES_PER_BOOK copies of the same title across
-- separate open borrow requests and active loans.
-- Enforced in borrowFlowService.js via pg_advisory_xact_lock (lockStudentLimits) + countHeldItems.
-- Keeps uq_borrowed_books_active_copy so the same physical copy can never be double-assigned.
--
-- Rollback (note: will fail if any student currently has 2+ Pending/Approved requests for the same book):
--   CREATE UNIQUE INDEX uq_borrow_requests_active_per_book
--     ON public.borrow_requests USING btree (user_id, book_id)
--     WHERE ((status)::text = ANY (ARRAY['Pending'::text, 'Approved'::text]));

DROP INDEX IF EXISTS public.uq_borrow_requests_active_per_book;
