-- ============================================================================
-- Chopify Upgrade v7: Production Hardening, Durable Ops State & Realtime
-- Safe & idempotent — run once in your Supabase SQL Editor.
-- ============================================================================

-- 1. Durable ops state store for Vercel/serverless deployments
--    (Stores settings, handover points, ratings, incidents, audit log, menu overrides,
--    and payout/wallet snapshots so nothing is lost on cold starts or read-only filesystems.)
CREATE TABLE IF NOT EXISTS public.ops_state_snapshots (
  key text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ops_state_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_full_access_ops_state_snapshots"
  ON public.ops_state_snapshots;
CREATE POLICY "service_role_full_access_ops_state_snapshots"
  ON public.ops_state_snapshots
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 2. Helpful indexes for reconciliation & realtime lookups
CREATE INDEX IF NOT EXISTS chopgate_live_orders_status_updated_idx
  ON public.chopgate_live_orders (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS otp_challenges_expires_at_idx
  ON public.otp_challenges (expires_at);

-- 3. Enable Supabase Realtime on live orders if publication exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'chopgate_live_orders'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chopgate_live_orders;
  END IF;
END $$;
