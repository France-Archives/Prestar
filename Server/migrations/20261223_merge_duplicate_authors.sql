-- Server/migrations/20261223_merge_duplicate_authors.sql
-- Early catalog loads created one author row per book ("Donald Knuth" 74 times). Authors with the
-- same name (capitals and spacing ignored) become one: their books move to the oldest row, a
-- biography is kept, the extra rows go. A unique index then refuses new duplicates. Re-runnable.
BEGIN;

CREATE TEMP TABLE author_keepers ON COMMIT DROP AS
SELECT author_id,
       min(author_id) OVER (PARTITION BY lower(regexp_replace(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '\s+', ' ', 'g'))) AS keeper
FROM public.authors;

UPDATE public.books b
SET author_id = k.keeper
FROM author_keepers k
WHERE b.author_id = k.author_id AND k.author_id <> k.keeper;

UPDATE public.authors a
SET biography = s.bio
FROM (
  SELECT k.keeper, (array_agg(au.biography ORDER BY au.author_id)
                    FILTER (WHERE au.biography IS NOT NULL AND btrim(au.biography) <> ''))[1] AS bio
  FROM author_keepers k JOIN public.authors au USING (author_id)
  GROUP BY k.keeper
) s
WHERE a.author_id = s.keeper AND (a.biography IS NULL OR btrim(a.biography) = '') AND s.bio IS NOT NULL;

DELETE FROM public.authors a
USING author_keepers k
WHERE a.author_id = k.author_id AND k.author_id <> k.keeper;

CREATE UNIQUE INDEX IF NOT EXISTS uq_authors_full_name
  ON public.authors (lower(regexp_replace(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '\s+', ' ', 'g')));

COMMIT;
