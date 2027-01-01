-- ============================================================================
-- ChopGate / Chopify — Upgrade v13: Vendor Shop & Settings Schema
-- Matches the Vendor Shop hub, Vendor Settings hub, Customer Storefront,
-- Courier pickup instructions, and Admin Vendors dashboard enhancements.
--
-- Safe & idempotent: can be run multiple times in Supabase SQL Editor.
-- All money is stored as integer pesewas.
-- Sensitive operational columns (hygiene_cert_url, auto_pause_minutes,
-- staff contacts) are never exposed to public/anon clients.
-- ============================================================================

-- 0. Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.chopgate_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Vendor Shop & Operational Settings (1 row per vendor)
-- Private/operational fields stay behind service_role; customers read from the
-- public_vendor_shop_settings view defined below.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_shop_settings (
  vendor_id text PRIMARY KEY,
  prep_minutes integer NOT NULL DEFAULT 25
    CHECK (prep_minutes IN (15, 25, 40, 60)),
  orders_paused boolean NOT NULL DEFAULT false,
  busy_mode boolean NOT NULL DEFAULT false,
  max_plates_per_batch integer
    CHECK (max_plates_per_batch IS NULL OR max_plates_per_batch BETWEEN 1 AND 500),
  max_active_orders integer
    CHECK (max_active_orders IS NULL OR max_active_orders BETWEEN 1 AND 100),
  auto_restock_daily boolean NOT NULL DEFAULT true,
  cutoff_reminder_minutes integer NOT NULL DEFAULT 15
    CHECK (cutoff_reminder_minutes BETWEEN 5 AND 60),
  operating_days text[] NOT NULL DEFAULT ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat']::text[]
    CHECK (operating_days <@ ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']::text[]),
  break_hours text NOT NULL DEFAULT ''
    CHECK (char_length(break_hours) <= 80),
  holiday_mode boolean NOT NULL DEFAULT false,
  holiday_until date,
  landmark_note text NOT NULL DEFAULT ''
    CHECK (char_length(landmark_note) <= 180),
  handover_instructions text NOT NULL DEFAULT ''
    CHECK (char_length(handover_instructions) <= 240),
  auto_pause_minutes integer
    CHECK (auto_pause_minutes IS NULL OR auto_pause_minutes BETWEEN 5 AND 180),
  default_packaging_fee_pesewas integer NOT NULL DEFAULT 0
    CHECK (default_packaging_fee_pesewas BETWEEN 0 AND 50000),
  min_order_pesewas integer NOT NULL DEFAULT 0
    CHECK (min_order_pesewas BETWEEN 0 AND 200000),
  repeat_chime_seconds integer NOT NULL DEFAULT 20
    CHECK (repeat_chime_seconds IN (10, 20, 30, 60)),
  payout_alerts_enabled boolean NOT NULL DEFAULT true,
  low_rating_alerts_enabled boolean NOT NULL DEFAULT true,
  compact_receipt_mode text NOT NULL DEFAULT 'a6'
    CHECK (compact_receipt_mode IN ('a6', '80mm', '58mm')),
  banner_url text NOT NULL DEFAULT ''
    CHECK (banner_url = '' OR banner_url ~* '^https?://' OR (banner_url LIKE '/%' AND banner_url NOT LIKE '//%')),
  hygiene_cert_url text NOT NULL DEFAULT ''
    CHECK (hygiene_cert_url = '' OR hygiene_cert_url ~* '^https?://' OR (hygiene_cert_url LIKE '/%' AND hygiene_cert_url NOT LIKE '//%')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_vendor_shop_settings_updated_at ON public.vendor_shop_settings;
CREATE TRIGGER trg_vendor_shop_settings_updated_at
  BEFORE UPDATE ON public.vendor_shop_settings
  FOR EACH ROW EXECUTE FUNCTION public.chopgate_touch_updated_at();

ALTER TABLE public.vendor_shop_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_shop_settings FROM anon, authenticated;
GRANT ALL ON public.vendor_shop_settings TO service_role;

-- Safe public storefront view (excludes hygiene_cert_url, auto_pause_minutes,
-- handover_instructions, alert settings, and receipt printer preferences)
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
  updated_at
FROM public.vendor_shop_settings;

GRANT SELECT ON public.public_vendor_shop_settings TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Per-Dish Storefront Metadata (featured flag, meal periods, sold-out)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_menu_item_meta (
  menu_item_id text PRIMARY KEY,
  vendor_id text NOT NULL,
  is_featured boolean NOT NULL DEFAULT false,
  sold_out_today boolean NOT NULL DEFAULT false,
  meal_periods text[] NOT NULL DEFAULT ARRAY['lunch']::text[]
    CHECK (meal_periods <@ ARRAY['breakfast', 'lunch', 'dinner']::text[]),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_menu_item_meta_vendor
  ON public.vendor_menu_item_meta (vendor_id, is_featured DESC);

DROP TRIGGER IF EXISTS trg_vendor_menu_item_meta_updated_at ON public.vendor_menu_item_meta;
CREATE TRIGGER trg_vendor_menu_item_meta_updated_at
  BEFORE UPDATE ON public.vendor_menu_item_meta
  FOR EACH ROW EXECUTE FUNCTION public.chopgate_touch_updated_at();

ALTER TABLE public.vendor_menu_item_meta ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.vendor_menu_item_meta TO service_role;
GRANT SELECT ON public.vendor_menu_item_meta TO anon, authenticated;

DROP POLICY IF EXISTS "vendor_menu_item_meta_select_public" ON public.vendor_menu_item_meta;
CREATE POLICY "vendor_menu_item_meta_select_public"
  ON public.vendor_menu_item_meta
  FOR SELECT TO anon, authenticated
  USING (true);

-- ----------------------------------------------------------------------------
-- 3. Vendor Add-ons & Customizations (integer pesewas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_addons (
  id text PRIMARY KEY,
  vendor_id text NOT NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  group_name text NOT NULL DEFAULT 'Extras' CHECK (char_length(trim(group_name)) BETWEEN 1 AND 40),
  price_pesewas integer NOT NULL DEFAULT 0 CHECK (price_pesewas BETWEEN 0 AND 100000),
  required boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_addons_vendor_active
  ON public.vendor_addons (vendor_id, active, group_name);

DROP TRIGGER IF EXISTS trg_vendor_addons_updated_at ON public.vendor_addons;
CREATE TRIGGER trg_vendor_addons_updated_at
  BEFORE UPDATE ON public.vendor_addons
  FOR EACH ROW EXECUTE FUNCTION public.chopgate_touch_updated_at();

ALTER TABLE public.vendor_addons ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.vendor_addons TO service_role;
GRANT SELECT ON public.vendor_addons TO anon, authenticated;

DROP POLICY IF EXISTS "vendor_addons_select_active" ON public.vendor_addons;
CREATE POLICY "vendor_addons_select_active"
  ON public.vendor_addons
  FOR SELECT TO anon, authenticated
  USING (active = true);

-- ----------------------------------------------------------------------------
-- 4. Vendor Promos & Combos (percent 1–80 OR fixed 100–500000 pesewas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_promos (
  id text PRIMARY KEY,
  vendor_id text NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 80),
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  value integer NOT NULL CHECK (
    (discount_type = 'percent' AND value BETWEEN 1 AND 80)
    OR (discount_type = 'fixed' AND value BETWEEN 100 AND 500000)
  ),
  min_order_pesewas integer NOT NULL DEFAULT 0 CHECK (min_order_pesewas BETWEEN 0 AND 500000),
  active boolean NOT NULL DEFAULT true,
  ends_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_promos_vendor_active
  ON public.vendor_promos (vendor_id, active, ends_at);

DROP TRIGGER IF EXISTS trg_vendor_promos_updated_at ON public.vendor_promos;
CREATE TRIGGER trg_vendor_promos_updated_at
  BEFORE UPDATE ON public.vendor_promos
  FOR EACH ROW EXECUTE FUNCTION public.chopgate_touch_updated_at();

ALTER TABLE public.vendor_promos ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.vendor_promos TO service_role;
GRANT SELECT ON public.vendor_promos TO anon, authenticated;

DROP POLICY IF EXISTS "vendor_promos_select_active" ON public.vendor_promos;
CREATE POLICY "vendor_promos_select_active"
  ON public.vendor_promos
  FOR SELECT TO anon, authenticated
  USING (active = true AND (ends_at IS NULL OR ends_at >= current_date));

-- ----------------------------------------------------------------------------
-- 5. Vendor Replies to Customer Reviews (1 reply per review)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_review_replies (
  review_id uuid PRIMARY KEY REFERENCES public.vendor_ratings(id) ON DELETE CASCADE,
  vendor_id text NOT NULL,
  reply text NOT NULL CHECK (char_length(trim(reply)) BETWEEN 1 AND 400),
  replied_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_review_replies_vendor
  ON public.vendor_review_replies (vendor_id, replied_at DESC);

DROP TRIGGER IF EXISTS trg_vendor_review_replies_updated_at ON public.vendor_review_replies;
CREATE TRIGGER trg_vendor_review_replies_updated_at
  BEFORE UPDATE ON public.vendor_review_replies
  FOR EACH ROW EXECUTE FUNCTION public.chopgate_touch_updated_at();

ALTER TABLE public.vendor_review_replies ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.vendor_review_replies TO service_role;
GRANT SELECT ON public.vendor_review_replies TO anon, authenticated;

DROP POLICY IF EXISTS "vendor_review_replies_select_public" ON public.vendor_review_replies;
CREATE POLICY "vendor_review_replies_select_public"
  ON public.vendor_review_replies
  FOR SELECT TO anon, authenticated
  USING (true);

-- ----------------------------------------------------------------------------
-- 6. Vendor Staff Members (order-only roles; never exposed publicly)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_staff_members (
  id text PRIMARY KEY,
  vendor_id text NOT NULL,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  contact text NOT NULL CHECK (char_length(trim(contact)) BETWEEN 1 AND 120),
  role text NOT NULL CHECK (role IN ('kitchen', 'cashier')),
  active boolean NOT NULL DEFAULT true,
  invited_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_staff_members_vendor
  ON public.vendor_staff_members (vendor_id, active);

DROP TRIGGER IF EXISTS trg_vendor_staff_members_updated_at ON public.vendor_staff_members;
CREATE TRIGGER trg_vendor_staff_members_updated_at
  BEFORE UPDATE ON public.vendor_staff_members
  FOR EACH ROW EXECUTE FUNCTION public.chopgate_touch_updated_at();

ALTER TABLE public.vendor_staff_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_staff_members FROM anon, authenticated;
GRANT ALL ON public.vendor_staff_members TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Optional helper view for Courier pickup notes (restricted to service_role)
-- Couriers receive only landmark_note & handover_instructions via server RPC.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.courier_vendor_pickup_notes AS
SELECT
  vendor_id,
  landmark_note,
  handover_instructions,
  prep_minutes,
  orders_paused,
  holiday_mode,
  updated_at
FROM public.vendor_shop_settings;

REVOKE ALL ON public.courier_vendor_pickup_notes FROM anon, authenticated;
GRANT SELECT ON public.courier_vendor_pickup_notes TO service_role;
