-- Paceline Runtime App Settings Schema (PostgreSQL / Supabase compatible)
-- Stores non-personal operational flags (Strava capacity pause switch, global announcement banner)
-- so the owner can toggle settings instantly without redeploying.
-- Contains ZERO Strava tokens, athlete IDs, or personal user data.

CREATE TABLE IF NOT EXISTS public.app_settings (
  key        TEXT PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 64),
  value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Lock down direct public PostgREST access in Supabase (server API accesses via DATABASE_URL)
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

INSERT INTO public.app_settings (key, value_json)
VALUES (
  'runtime_flags',
  '{"stravaCapacityFull":false,"stravaNoticeId":"","stravaNoticeEn":"","announcementEnabled":false,"announcementId":"","announcementEn":""}'::jsonb
)
ON CONFLICT (key) DO NOTHING;
