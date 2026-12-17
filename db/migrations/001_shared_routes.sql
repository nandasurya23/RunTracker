-- Paceline Shared Routes Shortlink Schema (PostgreSQL / Supabase compatible)
-- Optimized for minimal storage footprint: coordinates are stored as delta + zigzag varint binary (BYTEA),
-- averaging ~1.0-1.8 KB per 5K-21K route (~10x smaller than JSONB).

CREATE TABLE IF NOT EXISTS public.shared_routes (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  short_code       TEXT NOT NULL UNIQUE CHECK (char_length(short_code) BETWEEN 4 AND 12),
  content_hash     TEXT NOT NULL UNIQUE CHECK (char_length(content_hash) = 64),
  name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  distance_meters  INTEGER NOT NULL CHECK (distance_meters >= 0),
  point_count      SMALLINT NOT NULL CHECK (point_count BETWEEN 2 AND 1000),
  start_lat        REAL NOT NULL CHECK (start_lat BETWEEN -90 AND 90),
  start_lng        REAL NOT NULL CHECK (start_lng BETWEEN -180 AND 180),
  points_bin       BYTEA NOT NULL CHECK (octet_length(points_bin) BETWEEN 2 AND 12288),
  view_count       INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_accessed_at TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_shared_routes_created_at
  ON public.shared_routes (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shared_routes_expires_at
  ON public.shared_routes (expires_at)
  WHERE expires_at IS NOT NULL;

-- Lock down direct public PostgREST access in Supabase (server API accesses via DATABASE_URL / service role)
ALTER TABLE public.shared_routes ENABLE ROW LEVEL SECURITY;
