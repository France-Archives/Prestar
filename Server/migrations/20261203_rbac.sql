-- Migration: role-based access control stored in the database.
-- users.role stays as the ACCOUNT TYPE (Student / Librarian / Admin: which profile table and home page).
-- What a user may DO comes only from user_roles -> role_permissions -> permissions.
-- A user may hold many roles; their permissions are the union.

BEGIN;

CREATE TABLE IF NOT EXISTS public.permissions (
  permission_id SMALLSERIAL PRIMARY KEY,
  code          VARCHAR(50)  NOT NULL UNIQUE,
  description   VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.roles (
  role_id     SERIAL PRIMARY KEY,
  code        VARCHAR(50)  NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(255),
  is_system   BOOLEAN      NOT NULL DEFAULT FALSE, -- system roles can't be deleted or have their permissions edited
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id       INTEGER  NOT NULL REFERENCES public.roles(role_id) ON DELETE CASCADE,
  permission_id SMALLINT NOT NULL REFERENCES public.permissions(permission_id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id     BIGINT      NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  role_id     INTEGER     NOT NULL REFERENCES public.roles(role_id) ON DELETE RESTRICT,
  assigned_by BIGINT      REFERENCES public.users(user_id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles(role_id);

INSERT INTO public.permissions (code, description) VALUES
  ('STUDENT_SELF',     'Borrow, reserve, renew, upload COR and see own records'),
  ('CIRCULATION',      'Desk work: requests, handover, returns, lost books, reservations, renewals'),
  ('COR_REVIEW',       'Approve or reject student CORs'),
  ('FINE_PAYMENT',     'View fines and record cash payments'),
  ('FINE_WAIVE',       'Waive fines'),
  ('CATALOG_MANAGE',   'Add and edit books, copies, categories and authors'),
  ('SHELF_MANAGE',     'Move copies between shelves'),
  ('USER_MANAGE',      'View users, create staff accounts, assign roles'),
  ('ROLE_MANAGE',      'Create roles and change their permissions'),
  ('TERM_MANAGE',      'Create and edit academic terms'),
  ('SETTINGS_MANAGE',  'Change system settings and borrowing limits'),
  ('REPORTS_VIEW',     'View dashboards and reports'),
  ('AUDIT_VIEW',       'View the audit log'),
  ('NOTIFY_BROADCAST', 'View all notifications and send announcements')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.roles (code, name, description, is_system) VALUES
  ('STUDENT',               'Student',                  'Every student account',                                   TRUE),
  ('LIBRARIAN_CIRCULATION', 'Librarian – Circulation',  'Desk work, returns, COR review, fine payments, shelves',  FALSE),
  ('LIBRARIAN_FULL',        'Librarian – Everything',   'Circulation plus catalog management',                     FALSE),
  ('ADMIN',                 'Administrator',            'Full access',                                             TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM public.roles r
JOIN public.permissions p ON
     (r.code = 'STUDENT'               AND p.code = 'STUDENT_SELF')
  OR (r.code = 'LIBRARIAN_CIRCULATION' AND p.code IN ('CIRCULATION','COR_REVIEW','FINE_PAYMENT','SHELF_MANAGE'))
  OR (r.code = 'LIBRARIAN_FULL'        AND p.code IN ('CIRCULATION','COR_REVIEW','FINE_PAYMENT','SHELF_MANAGE','CATALOG_MANAGE'))
  OR (r.code = 'ADMIN'                 AND p.code <> 'STUDENT_SELF')
ON CONFLICT DO NOTHING;

-- Backfill: existing librarians get Everything so nobody loses access today.
INSERT INTO public.user_roles (user_id, role_id)
SELECT u.user_id, r.role_id
FROM public.users u
JOIN public.roles r ON r.code = CASE u.role
  WHEN 'Student'   THEN 'STUDENT'
  WHEN 'Librarian' THEN 'LIBRARIAN_FULL'
  WHEN 'Admin'     THEN 'ADMIN'
END
ON CONFLICT DO NOTHING;

COMMIT;
