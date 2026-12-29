-- Migration 006: Google Health / Fit & Strava OAuth connections and daily metrics

CREATE TABLE IF NOT EXISTS public.health_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google_fit', 'strava')),
  access_token text NOT NULL,
  refresh_token text,
  expires_at timestamptz,
  external_athlete_id text,
  scope text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);

CREATE TABLE IF NOT EXISTS public.health_daily_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google_fit', 'strava')),
  metric_date date NOT NULL,
  steps integer,
  heart_rate_bpm integer,
  calories_kcal integer,
  active_minutes integer,
  distance_meters numeric(10, 2),
  sleep_minutes integer,
  recent_activity_name text,
  recent_activity_type text,
  raw_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider, metric_date)
);

ALTER TABLE public.health_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_daily_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS health_connections_owner ON public.health_connections;
CREATE POLICY health_connections_owner ON public.health_connections
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS health_daily_metrics_owner ON public.health_daily_metrics;
CREATE POLICY health_daily_metrics_owner ON public.health_daily_metrics
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_health_daily_metrics_user_date
  ON public.health_daily_metrics (user_id, metric_date DESC);
