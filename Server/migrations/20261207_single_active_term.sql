-- Server/migrations/20261207_single_active_term.sql
-- At most one academic term may be Active (the app reads it with getActiveTerm()).
-- Keeps the Active term with the lowest term_id among those whose dates contain today
-- (if none contains today, the newest by start_date, which is what getActiveTerm() picked);
-- every other Active term becomes Upcoming (starts after today) or Completed.
-- Re-runnable: the UPDATE is a no-op once a single Active term remains.
BEGIN;

WITH keeper AS (
  SELECT term_id
  FROM public.academic_terms
  WHERE status = 'Active'
  ORDER BY
    (start_date <= CURRENT_DATE AND end_date >= CURRENT_DATE) DESC,
    CASE WHEN start_date <= CURRENT_DATE AND end_date >= CURRENT_DATE THEN term_id END ASC,
    start_date DESC,
    term_id ASC
  LIMIT 1
)
UPDATE public.academic_terms
SET status = CASE WHEN start_date > CURRENT_DATE THEN 'Upcoming' ELSE 'Completed' END
WHERE status = 'Active'
  AND term_id NOT IN (SELECT term_id FROM keeper);

CREATE UNIQUE INDEX IF NOT EXISTS uq_academic_terms_single_active
  ON public.academic_terms ((status))
  WHERE status = 'Active';

COMMIT;
