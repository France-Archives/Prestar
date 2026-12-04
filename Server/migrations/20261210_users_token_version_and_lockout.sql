-- Server/migrations/20261210_users_token_version_and_lockout.sql
-- Session revocation and per-account login lockout.
-- token_version is copied into every JWT; bumping it (password reset) invalidates older sessions.
-- Existing rows get 0, and tokens issued before this migration carry no version claim, which the
-- auth middleware reads as 0, so nobody is logged out by applying it.
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ NULL;

COMMIT;
