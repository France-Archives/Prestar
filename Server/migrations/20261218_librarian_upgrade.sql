-- Server/migrations/20261218_librarian_upgrade.sql
-- Librarian applications become an upgrade of an existing account: a student applies, an admin approves
-- (adds a librarian role, keeps the student role) or rejects. The 20261217 table held no rows and was never
-- released, so it is replaced. Re-runnable.
BEGIN;

DROP TABLE IF EXISTS public.librarian_applications;

CREATE TABLE public.librarian_applications (
  application_id     BIGSERIAL PRIMARY KEY,
  user_id            BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  note               VARCHAR(500) NULL,
  status             VARCHAR(20)  NOT NULL DEFAULT 'Pending'
                       CHECK (status IN ('Pending','Approved','Rejected')),
  submitted_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  reviewed_by        BIGINT NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  reviewed_at        TIMESTAMPTZ NULL,
  review_reason      VARCHAR(500) NULL,
  approved_role_code VARCHAR(50) NULL CHECK (approved_role_code IN ('LIBRARIAN_CIRCULATION','LIBRARIAN_FULL')),
  employee_number    VARCHAR(50) NULL,
  CHECK (status <> 'Approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
                                  AND approved_role_code IS NOT NULL AND employee_number IS NOT NULL)),
  CHECK (status <> 'Rejected' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
                                  AND length(btrim(coalesce(review_reason, ''))) > 0)),
  CHECK (status <> 'Pending' OR (reviewed_by IS NULL AND reviewed_at IS NULL AND review_reason IS NULL
                                 AND approved_role_code IS NULL AND employee_number IS NULL))
);

CREATE UNIQUE INDEX uq_librarian_applications_pending_user
  ON public.librarian_applications (user_id) WHERE status = 'Pending';

CREATE INDEX ix_librarian_applications_status_submitted
  ON public.librarian_applications (status, submitted_at DESC);

COMMIT;
