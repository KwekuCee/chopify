-- Chopify Multi-Portal Modernization Schema Upgrade for Supabase
-- Run this script in Supabase Dashboard -> SQL Editor.
-- Idempotent: safe to re-run without overwriting existing production data.
-- All money values are stored as integer pesewas (100 pesewas = GH¢1.00).

-- ============================================================================
-- 1. CUSTOMER PORTAL UPGRADES
--    - Favourite dishes for 1-tap reorder
--    - Structured 3-tap order issue reports linked to support_tickets
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customer_favourite_dishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text NOT NULL,
  vendor_id text NOT NULL,
  dish_id text NOT NULL,
  dish_name text NOT NULL,
  vendor_name text NOT NULL,
  price_pesewas integer NOT NULL CHECK (price_pesewas >= 0),
  image_key text NOT NULL DEFAULT 'jollof',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, dish_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_fav_dishes_account
  ON public.customer_favourite_dishes (account_id, created_at DESC);

GRANT ALL ON public.customer_favourite_dishes TO service_role;
GRANT SELECT, INSERT, DELETE ON public.customer_favourite_dishes TO authenticated;
ALTER TABLE public.customer_favourite_dishes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'customer_favourite_dishes'
      AND policyname = 'Customers manage own favourite dishes'
  ) THEN
    CREATE POLICY "Customers manage own favourite dishes"
      ON public.customer_favourite_dishes
      FOR ALL TO authenticated
      USING (account_id = auth.uid()::text)
      WITH CHECK (account_id = auth.uid()::text);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.order_issue_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL,
  account_id text NOT NULL,
  customer_name text NOT NULL DEFAULT '',
  customer_phone text NOT NULL DEFAULT '',
  vendor_id text,
  courier_id text,
  category text NOT NULL CHECK (
    category IN ('missing_item', 'spilled_pack', 'wrong_meal', 'late_delivery', 'other')
  ),
  details text NOT NULL DEFAULT '',
  photo_url text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'credited', 'resolved')),
  credit_pesewas integer NOT NULL DEFAULT 0 CHECK (credit_pesewas >= 0),
  resolution_note text NOT NULL DEFAULT '',
  support_ticket_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_order_issue_reports_order
  ON public.order_issue_reports (order_number, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_issue_reports_account
  ON public.order_issue_reports (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_issue_reports_status
  ON public.order_issue_reports (status, created_at DESC);

GRANT ALL ON public.order_issue_reports TO service_role;
GRANT SELECT, INSERT ON public.order_issue_reports TO authenticated;
ALTER TABLE public.order_issue_reports ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'order_issue_reports'
      AND policyname = 'Customers read own order issues'
  ) THEN
    CREATE POLICY "Customers read own order issues"
      ON public.order_issue_reports
      FOR SELECT TO authenticated
      USING (account_id = auth.uid()::text);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'order_issue_reports'
      AND policyname = 'Customers create own order issues'
  ) THEN
    CREATE POLICY "Customers create own order issues"
      ON public.order_issue_reports
      FOR INSERT TO authenticated
      WITH CHECK (account_id = auth.uid()::text);
  END IF;
END $$;

-- ============================================================================
-- 2. VENDOR PORTAL UPGRADES
--    - Quick kitchen busy-pause controls (15m / 30m / manual resume)
--    - Courier pickup handover PIN verification on live orders
-- ============================================================================

ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS kitchen_busy_until timestamptz,
  ADD COLUMN IF NOT EXISTS kitchen_busy_reason text NOT NULL DEFAULT '';

-- ============================================================================
-- 3. COURIER PORTAL UPGRADES
--    - Explicit shift status (online / on_break / offline) & bag capacity
--    - Gate arrival timer timestamp & handover proof metadata on live orders
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.courier_shift_states (
  courier_id text PRIMARY KEY,
  shift_status text NOT NULL DEFAULT 'online' CHECK (shift_status IN ('online', 'on_break', 'offline')),
  bag_capacity integer NOT NULL DEFAULT 6 CHECK (bag_capacity BETWEEN 1 AND 30),
  high_contrast_mode boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.courier_shift_states TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.courier_shift_states TO authenticated;
ALTER TABLE public.courier_shift_states ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'courier_shift_states'
      AND policyname = 'Couriers manage own shift state'
  ) THEN
    CREATE POLICY "Couriers manage own shift state"
      ON public.courier_shift_states
      FOR ALL TO authenticated
      USING (courier_id = auth.uid()::text)
      WITH CHECK (courier_id = auth.uid()::text);
  END IF;
END $$;

-- ============================================================================
-- 4. LIVE ORDERS & ADMIN SLA / UNIT ECONOMICS INDEXES
--    - Extends chopgate_live_orders if present with pickup handover PIN,
--      gate arrival timestamp, and proof-of-delivery photo/note fields.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'chopgate_live_orders'
  ) THEN
    ALTER TABLE public.chopgate_live_orders
      ADD COLUMN IF NOT EXISTS pickup_handover_pin text,
      ADD COLUMN IF NOT EXISTS pickup_verified_at timestamptz,
      ADD COLUMN IF NOT EXISTS arrived_at_gate_at timestamptz,
      ADD COLUMN IF NOT EXISTS delivery_proof_note text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS delivery_proof_photo_url text;

    CREATE INDEX IF NOT EXISTS idx_live_orders_status_updated
      ON public.chopgate_live_orders (status, updated_at DESC);

    CREATE INDEX IF NOT EXISTS idx_live_orders_created_at
      ON public.chopgate_live_orders (created_at DESC);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'vendor_payout_requests'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_vendor_payouts_status_requested
      ON public.vendor_payout_requests (status, requested_at DESC);
  END IF;
END $$;
