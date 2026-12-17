-- Server/migrations/20261220_shelves.sql
-- A real shelf list. book_copies.shelf_location stays the shelf's name (no FK); copies may only be set to a listed name.
-- Backfills one shelf per distinct trimmed shelf_location (case-insensitive, most common spelling wins). Re-runnable.
CREATE TABLE IF NOT EXISTS public.shelves (
  shelf_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shelves_name_ci ON public.shelves (lower(btrim(name)));

INSERT INTO public.shelves (name)
SELECT name FROM (
  SELECT DISTINCT ON (lower(btrim(shelf_location))) btrim(shelf_location) AS name
  FROM public.book_copies
  WHERE btrim(coalesce(shelf_location, '')) <> ''
  GROUP BY lower(btrim(shelf_location)), btrim(shelf_location)
  ORDER BY lower(btrim(shelf_location)), count(*) DESC, btrim(shelf_location)
) picked
ON CONFLICT DO NOTHING;
