-- Server/migrations/20261222_notification_audience.sql
-- Which view a notification belongs to, so an account that is both student and librarian sees
-- student notices in the student view and staff notices in the staff view. 'All' shows in both. Re-runnable.
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS audience VARCHAR(10) NOT NULL DEFAULT 'Student';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_notifications_audience') THEN
    ALTER TABLE public.notifications
      ADD CONSTRAINT chk_notifications_audience CHECK (audience IN ('Student', 'Staff', 'All'));
  END IF;
END $$;

-- Existing rows: staff work notices become Staff; account-wide notices become All.
UPDATE public.notifications n SET audience = 'Staff'
WHERE n.audience = 'Student'
  AND (n.type = 'LIBRARIAN_APPLICATION_SUBMITTED'
    OR (n.type = 'COR_SUBMITTED' AND NOT EXISTS (
          SELECT 1 FROM public.student_verifications sv
          WHERE sv.verification_id = n.related_entity_id AND sv.user_id = n.user_id)));

UPDATE public.notifications SET audience = 'All'
WHERE audience = 'Student' AND type IN ('GENERAL', 'LIBRARIAN_APPLICATION_APPROVED')
   OR (audience = 'Student' AND type IN ('ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED') AND title IN ('Account suspended', 'Account reactivated'));

CREATE INDEX IF NOT EXISTS idx_notifications_user_audience ON public.notifications(user_id, audience);
