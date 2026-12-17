-- Paceline Nearby Public Routes Migration (PostgreSQL / Supabase)
-- Adds opt-in public directory flag and partial B-Tree spatial bounding-box index
-- so GET /api/routes/nearby only scans public routes inside the user's GPS radius.

ALTER TABLE public.shared_routes
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_shared_routes_public_geo
  ON public.shared_routes (start_lat, start_lng)
  WHERE is_public = TRUE AND expires_at IS NULL;
