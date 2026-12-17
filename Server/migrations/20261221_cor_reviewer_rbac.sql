-- Server/migrations/20261221_cor_reviewer_rbac.sql
-- A student upgraded to librarian keeps users.role = 'Student' and gets COR_REVIEW through RBAC.
-- The reviewer check now accepts either the legacy staff role or the COR_REVIEW permission,
-- matching the server's can("COR_REVIEW") route check. Re-runnable.
CREATE OR REPLACE FUNCTION public.fn_check_verification_reviewer()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status IN ('Approved', 'Rejected') THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.users u
            WHERE u.user_id = NEW.reviewed_by
              AND u.status = 'Active'
              AND (
                u.role IN ('Librarian', 'Admin')
                OR EXISTS (
                  SELECT 1
                  FROM public.user_roles ur
                  JOIN public.role_permissions rp ON rp.role_id = ur.role_id
                  JOIN public.permissions p ON p.permission_id = rp.permission_id
                  WHERE ur.user_id = u.user_id AND p.code = 'COR_REVIEW'
                )
              )
        ) THEN
            RAISE EXCEPTION
              'Only an active librarian or admin can review student verification.';
        END IF;

        IF NEW.reviewed_at IS NULL THEN
            RAISE EXCEPTION
              'A review timestamp is required for approved or rejected verification.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
