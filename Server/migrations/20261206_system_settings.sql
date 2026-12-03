-- Migration: admin-editable system settings (borrowing limits).
-- One row per changed setting; a missing row means "use the default from config/libraryRules.js".
CREATE TABLE IF NOT EXISTS public.system_settings (
  key        VARCHAR(64) PRIMARY KEY,
  value      INTEGER     NOT NULL,
  updated_by BIGINT      REFERENCES public.users(user_id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
