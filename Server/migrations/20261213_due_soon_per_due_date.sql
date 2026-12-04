-- Server/migrations/20261213_due_soon_per_due_date.sql
-- A renewal moves a loan's due date, so DUE_SOON is now sent once per loan per due date:
-- notifications.loan_due_date records the due date a DUE_SOON notice was sent for.
-- LOAN_OVERDUE stays once per loan.
BEGIN;

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS loan_due_date DATE;

-- Existing DUE_SOON notices count as sent for the loan's current due date.
UPDATE public.notifications n
   SET loan_due_date = bb.due_date
  FROM public.borrowed_books bb
 WHERE n.type = 'DUE_SOON' AND n.related_entity_type = 'LOAN'
   AND n.loan_due_date IS NULL AND bb.borrow_id = n.related_entity_id;

DROP INDEX IF EXISTS public.uq_notifications_loan_notice;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_loan_overdue
  ON public.notifications (related_entity_id)
  WHERE type = 'LOAN_OVERDUE' AND related_entity_type = 'LOAN';

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_due_soon
  ON public.notifications (related_entity_id, loan_due_date)
  WHERE type = 'DUE_SOON' AND related_entity_type = 'LOAN';

COMMIT;
