-- ============================================================================
-- ChopGate / Chopify — Upgrades v14: Shop Logo, Pinpoint Coordinates & Fast Claiming
-- ============================================================================
-- Run this idempotent script in Supabase SQL Editor after upgrades-v13.
-- 1. Adds optional logo_url to public.vendor_shop_settings & exposes it on
--    public.public_vendor_shop_settings (banner_url & logo_url validated).
-- 2. Adds customer_lat / customer_lng columns to public.chopgate_live_orders
--    with coordinate range checks so couriers route to exact pinned drops.
-- 3. Adds a partial index for fast unclaimed outside-courier order lookups.
-- ============================================================================

-- 1. Shop Logo URL on vendor_shop_settings + public view
ALTER TABLE public.vendor_shop_settings
  ADD COLUMN IF NOT EXISTS logo_url text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'vendor_shop_settings_logo_url_check'
  ) THEN
    ALTER TABLE public.vendor_shop_settings
      ADD CONSTRAINT vendor_shop_settings_logo_url_check
      CHECK (
        logo_url = ''
        OR logo_url ~* '^https?://'
        OR (logo_url LIKE '/%' AND logo_url NOT LIKE '//%')
      );
  END IF;
END $$;

CREATE OR REPLACE VIEW public.public_vendor_shop_settings AS
SELECT
  vendor_id,
  prep_minutes,
  orders_paused,
  busy_mode,
  operating_days,
  break_hours,
  holiday_mode,
  holiday_until,
  default_packaging_fee_pesewas,
  min_order_pesewas,
  banner_url,
  updated_at,
  logo_url
FROM public.vendor_shop_settings;

GRANT SELECT ON public.public_vendor_shop_settings TO anon, authenticated, service_role;

-- 2. Customer pinpoint delivery coordinates on chopgate_live_orders
ALTER TABLE public.chopgate_live_orders
  ADD COLUMN IF NOT EXISTS customer_lat double precision,
  ADD COLUMN IF NOT EXISTS customer_lng double precision;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chopgate_live_orders_customer_lat_check'
  ) THEN
    ALTER TABLE public.chopgate_live_orders
      ADD CONSTRAINT chopgate_live_orders_customer_lat_check
      CHECK (customer_lat IS NULL OR (customer_lat BETWEEN -90 AND 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chopgate_live_orders_customer_lng_check'
  ) THEN
    ALTER TABLE public.chopgate_live_orders
      ADD CONSTRAINT chopgate_live_orders_customer_lng_check
      CHECK (customer_lng IS NULL OR (customer_lng BETWEEN -180 AND 180));
  END IF;
END $$;

-- Backfill existing JSONB coordinates where present
UPDATE public.chopgate_live_orders
SET
  customer_lat = CASE
    WHEN (order_data->>'customerLat') ~ '^-?[0-9]+(\.[0-9]+)?$'
         AND (order_data->>'customerLat')::double precision BETWEEN -90 AND 90
      THEN (order_data->>'customerLat')::double precision
    ELSE customer_lat
  END,
  customer_lng = CASE
    WHEN (order_data->>'customerLng') ~ '^-?[0-9]+(\.[0-9]+)?$'
         AND (order_data->>'customerLng')::double precision BETWEEN -180 AND 180
      THEN (order_data->>'customerLng')::double precision
    ELSE customer_lng
  END
WHERE (customer_lat IS NULL AND order_data ? 'customerLat')
   OR (customer_lng IS NULL AND order_data ? 'customerLng');

-- 3. Fast index for unclaimed active outside-courier orders
CREATE INDEX IF NOT EXISTS chopgate_live_orders_unclaimed_active_idx
  ON public.chopgate_live_orders (status, created_at DESC)
  WHERE assigned_courier_id IS NULL
    AND status IN ('placed', 'accepted', 'preparing', 'ready');

-- 4. Keep courier_tier synced with vehicle_type on existing couriers
DO $$
BEGIN
  IF to_regclass('public.couriers') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'couriers' AND column_name = 'courier_tier'
     )
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'couriers' AND column_name = 'vehicle_type'
     ) THEN
    UPDATE public.couriers
    SET courier_tier = 'outside_rider'
    WHERE vehicle_type IN ('motorbike', 'bicycle')
      AND courier_tier IS DISTINCT FROM 'outside_rider';
  END IF;
END $$;

-- Notify PostgREST schema cache reload (safe no-op if unavailable)
NOTIFY pgrst, 'reload schema';
