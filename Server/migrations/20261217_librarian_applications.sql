-- Server/migrations/20261217_librarian_applications.sql
-- Public "apply to be a librarian" requests an admin approves or rejects. password_hash is kept only
-- while Pending. No prestar_audit trigger on purpose (it would copy password_hash into audit_logs);
-- the service writes audit entries explicitly. Re-runnable.
BEGIN;

CREATE TABLE IF NOT EXISTS public.librarian_applications (
  application_id     BIGSERIAL PRIMARY KEY,
  email              VARCHAR(255) NOT NULL,
  first_name         VARCHAR(100) NOT NULL,
  last_name          VARCHAR(100) NOT NULL,
  employee_number    VARCHAR(50)  NOT NULL,
  password_hash      TEXT NULL,
  status             VARCHAR(20)  NOT NULL DEFAULT 'Pending'
                       CHECK (status IN ('Pending','Approved','Rejected')),
  submitted_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  reviewed_by        BIGINT NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  reviewed_at        TIMESTAMPTZ NULL,
  review_reason      TEXT NULL,
  approved_role_code VARCHAR(50) NULL,
  user_id            BIGINT NULL REFERENCES public.users(user_id) ON DELETE SET NULL,
  CHECK ((status = 'Pending') = (reviewed_at IS NULL)),
  CHECK (status <> 'Pending' OR password_hash IS NOT NULL),
  CHECK (status <> 'Rejected' OR length(btrim(coalesce(review_reason, ''))) > 0),
  CHECK (status <> 'Approved' OR (user_id IS NOT NULL AND approved_role_code IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_librarian_applications_pending_email
  ON public.librarian_applications (lower(email)) WHERE status = 'Pending';

CREATE INDEX IF NOT EXISTS ix_librarian_applications_status_submitted
  ON public.librarian_applications (status, submitted_at DESC);

COMMIT;
