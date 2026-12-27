-- Chopify schema upgrade v10: Blue Gate dispatch safety, daily on-site check-in,
-- 15-minute ETA pre-alerting, 3/7-minute unclaimed escalation, release tracking,
-- and atomic pickup claim RPC.

-- 1. Daily "I'm on site" check-in fields on couriers
DO $$
BEGIN
  IF to_regclass('public.couriers') IS NOT NULL THEN
    ALTER TABLE public.couriers
      ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS last_online_at timestamptz,
      ADD COLUMN IF NOT EXISTS on_site_checked_in_at timestamptz,
      ADD COLUMN IF NOT EXISTS on_site_expires_at timestamptz;
  END IF;
END $$;

-- 2. ETA pre-alert, escalation deadlines, and release tracking on blue_gate_pickups
DO $$
BEGIN
  IF to_regclass('public.blue_gate_pickups') IS NOT NULL THEN
    ALTER TABLE public.blue_gate_pickups
      ADD COLUMN IF NOT EXISTS outside_rider_eta_minutes integer NOT NULL DEFAULT 15,
      ADD COLUMN IF NOT EXISTS alert_scheduled_at timestamptz,
      ADD COLUMN IF NOT EXISTS initial_alert_sent_at timestamptz,
      ADD COLUMN IF NOT EXISTS realert_sent_at timestamptz,
      ADD COLUMN IF NOT EXISTS backup_alert_sent_at timestamptz,
      ADD COLUMN IF NOT EXISTS backup_escalated_to_courier_id text,
      ADD COLUMN IF NOT EXISTS backup_escalated_to_courier_name text,
      ADD COLUMN IF NOT EXISTS release_count integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS last_released_at timestamptz,
      ADD COLUMN IF NOT EXISTS last_release_reason text;
  END IF;
END $$;

-- 3. Atomic claim helper for blue_gate_pickups (prevents double claims under high traffic)
CREATE OR REPLACE FUNCTION public.claim_blue_gate_pickup_atomic(
  p_pickup_id text,
  p_courier_id text,
  p_courier_name text,
  p_courier_phone text
)
RETURNS public.blue_gate_pickups
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row public.blue_gate_pickups;
BEGIN
  UPDATE public.blue_gate_pickups
  SET
    assigned_courier_id = p_courier_id,
    assigned_courier_name = p_courier_name,
    assigned_courier_phone = p_courier_phone,
    status = 'accepted',
    updated_at = now()
  WHERE id = p_pickup_id
    AND status = 'open'
    AND assigned_courier_id IS NULL
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_blue_gate_pickup_atomic(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_blue_gate_pickup_atomic(text, text, text, text) TO service_role;
