-- =============================================================================
-- Chopify — Full Production & Pilot Supabase PostgreSQL Schema
-- Run this entire script in the Supabase SQL Editor (public schema).
-- Covers: Roles & RBAC, Vendors & Daily/Weekly Menus, Lunch Slots,
--       Customer Carts & Live/Preview Orders, Batch Runs, Rider Credit Ledger,
--       Handover Verification (3-attempt lock), Vendor Weekly Billing & Grace,
--       Cash Settlement, Append-Only Audit Log, Ratings & Support Tickets.
-- All money is stored strictly as integer pesewas (100 pesewas = GH¢1.00).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Platform Settings (Admin-configurable defaults; PRD Section 11)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_settings (
  id text PRIMARY KEY DEFAULT 'default',
  delivery_fee_pesewas integer NOT NULL DEFAULT 500 CHECK (delivery_fee_pesewas >= 0),
  service_charge_pesewas integer NOT NULL DEFAULT 150 CHECK (service_charge_pesewas >= 0),
  rider_min_online_pesewas integer NOT NULL DEFAULT 1500 CHECK (rider_min_online_pesewas >= 0),
  rider_min_topup_pesewas integer NOT NULL DEFAULT 1000 CHECK (rider_min_topup_pesewas > 0),
  rider_credit_cap_pesewas integer NOT NULL DEFAULT 30000 CHECK (rider_credit_cap_pesewas >= 1500),
  rider_cash_cap_pesewas integer NOT NULL DEFAULT 30000 CHECK (rider_cash_cap_pesewas > 0),
  refund_fee_bps integer NOT NULL DEFAULT 500 CHECK (refund_fee_bps BETWEEN 0 AND 2000),
  refund_fee_min_pesewas integer NOT NULL DEFAULT 200,
  refund_fee_max_pesewas integer NOT NULL DEFAULT 1500,
  default_commission_bps integer NOT NULL DEFAULT 1000 CHECK (default_commission_bps BETWEEN 1000 AND 1500),
  cutoff_time_gmt time NOT NULL DEFAULT '11:30:00',
  handover_time_gmt time NOT NULL DEFAULT '12:30:00',
  max_orders_per_run integer NOT NULL DEFAULT 20 CHECK (max_orders_per_run BETWEEN 1 AND 50),
  max_orders_per_slot integer NOT NULL DEFAULT 60 CHECK (max_orders_per_slot BETWEEN 1 AND 500),
  vendor_accept_minutes integer NOT NULL DEFAULT 10,
  rider_offer_minutes integer NOT NULL DEFAULT 3,
  no_show_wait_minutes integer NOT NULL DEFAULT 5,
  strikes_to_suspend integer NOT NULL DEFAULT 3,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.admin_settings (id, delivery_fee_pesewas, rider_min_online_pesewas)
VALUES ('default', 500, 1500)
ON CONFLICT (id) DO UPDATE
SET delivery_fee_pesewas = 500,
    rider_min_online_pesewas = 1500,
    updated_at = now();

-- -----------------------------------------------------------------------------
-- 2. User Roles & Profiles (RBAC for Customer, Vendor, Rider, Admin)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'vendor', 'rider', 'admin')),
  full_name text NOT NULL DEFAULT '',
  phone_e164 text,
  policy_version text,
  consented_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Helper functions used by RLS policies
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.user_roles WHERE user_id = auth.uid()),
    'customer'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() = 'admin';
$$;

-- -----------------------------------------------------------------------------
-- 3. Vendors, Menu Items & Price Change Parity Log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendors (
  id text PRIMARY KEY,
  owner_user_id uuid REFERENCES auth.users(id),
  name text NOT NULL,
  description text NOT NULL,
  cuisine text NOT NULL,
  momo_number text NOT NULL DEFAULT '',
  rating numeric(2,1) NOT NULL DEFAULT 4.8,
  review_count integer NOT NULL DEFAULT 0,
  billing_status text NOT NULL DEFAULT 'active' CHECK (billing_status IN ('pending', 'active', 'grace', 'paused')),
  menu_mode text NOT NULL DEFAULT 'weekly' CHECK (menu_mode IN ('daily', 'weekly')),
  menu_published_date date,
  is_open boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  commission_bps integer NOT NULL DEFAULT 1000 CHECK (commission_bps BETWEEN 1000 AND 1500),
  hygiene_cert_expiry date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.menu_items (
  id text PRIMARY KEY,
  vendor_id text NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL,
  price_pesewas integer NOT NULL CHECK (price_pesewas > 0),
  category text NOT NULL,
  image_key text NOT NULL,
  available boolean NOT NULL DEFAULT true,
  stock_limit integer CHECK (stock_limit IS NULL OR stock_limit >= 0),
  sold_count integer NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS menu_items_vendor_idx ON public.menu_items(vendor_id);

CREATE TABLE IF NOT EXISTS public.vendor_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id text NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  menu_item_id text NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  old_price_pesewas integer NOT NULL,
  new_price_pesewas integer NOT NULL,
  pct_change numeric(6,2) NOT NULL,
  parity_warning boolean NOT NULL DEFAULT false,
  changed_by uuid REFERENCES auth.users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.owns_vendor(p_vendor_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.vendors
    WHERE id = p_vendor_id AND owner_user_id = auth.uid()
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Lunch Slots (11:30 GMT Cut-Off -> 12:30 GMT Handover)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lunch_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_date date NOT NULL UNIQUE,
  drop_point text NOT NULL DEFAULT 'Parliament House · Main gate',
  cutoff_at timestamptz NOT NULL,
  handover_at timestamptz NOT NULL,
  max_orders_per_run integer NOT NULL DEFAULT 20 CHECK (max_orders_per_run > 0),
  max_orders_per_slot integer NOT NULL DEFAULT 60 CHECK (max_orders_per_slot > 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'holiday')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. Riders, Immutable Rider Credit Ledger & Refunds
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.riders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  momo_number text NOT NULL,
  guarantor_name text NOT NULL DEFAULT '',
  national_id_ref text NOT NULL DEFAULT '',
  profile_photo_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'suspended')),
  is_online boolean NOT NULL DEFAULT false,
  available_credit_pesewas integer NOT NULL DEFAULT 0 CHECK (available_credit_pesewas >= 0 AND available_credit_pesewas <= 30000),
  reserved_credit_pesewas integer NOT NULL DEFAULT 0 CHECK (reserved_credit_pesewas >= 0),
  cash_held_pesewas integer NOT NULL DEFAULT 0 CHECK (cash_held_pesewas >= 0 AND cash_held_pesewas <= 30000),
  strikes_30d integer NOT NULL DEFAULT 0 CHECK (strikes_30d >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rider_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES public.riders(id) ON DELETE RESTRICT,
  entry_type text NOT NULL CHECK (
    entry_type IN ('topup', 'run_reserve', 'delivery_settle', 'reserve_release', 'refund_debit', 'admin_adjustment')
  ),
  amount_pesewas integer NOT NULL, -- positive for credit, negative for debit
  balance_after_pesewas integer NOT NULL CHECK (balance_after_pesewas >= 0),
  reference_id text,
  idempotency_key text UNIQUE,
  reason text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rider_ledger_rider_created_idx ON public.rider_ledger_entries(rider_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.rider_credit_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id uuid NOT NULL REFERENCES public.riders(id) ON DELETE RESTRICT,
  requested_pesewas integer NOT NULL CHECK (requested_pesewas >= 200),
  admin_fee_pesewas integer NOT NULL CHECK (admin_fee_pesewas BETWEEN 200 AND 1500),
  net_pesewas integer NOT NULL CHECK (net_pesewas > 0),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'paid', 'failed', 'rejected')),
  provider_ref text,
  approved_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 6. Batch Delivery Runs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.delivery_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_number text NOT NULL UNIQUE,
  slot_id uuid NOT NULL REFERENCES public.lunch_slots(id) ON DELETE RESTRICT,
  rider_id uuid REFERENCES public.riders(id),
  drop_point text NOT NULL DEFAULT 'Parliament House · Main gate',
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'accepted', 'in_progress', 'completed', 'reassigned', 'expired')),
  order_count integer NOT NULL DEFAULT 0 CHECK (order_count >= 0),
  total_service_charge_pesewas integer NOT NULL DEFAULT 0,
  total_cod_food_pesewas integer NOT NULL DEFAULT 0 CHECK (total_cod_food_pesewas <= 30000),
  offered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  completed_at timestamptz
);

-- -----------------------------------------------------------------------------
-- 7. Customer Carts, Live Orders, Preview Orders & Audit Trail
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_carts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]',
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 140),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  slot_id uuid NOT NULL REFERENCES public.lunch_slots(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  vendor_id text NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  run_id uuid REFERENCES public.delivery_runs(id),
  rider_id uuid REFERENCES public.riders(id),
  items jsonb NOT NULL,
  food_total_pesewas integer NOT NULL CHECK (food_total_pesewas > 0),
  delivery_fee_pesewas integer NOT NULL DEFAULT 500 CHECK (delivery_fee_pesewas >= 0),
  delivery_window text NOT NULL DEFAULT 'break' CHECK (delivery_window IN ('break', 'outside_break')),
  requested_delivery_time text NOT NULL DEFAULT '',
  assigned_courier_photo_url text,
  commission_bps_snapshot integer NOT NULL CHECK (commission_bps_snapshot BETWEEN 1000 AND 1500),
  payment_mode text NOT NULL CHECK (payment_mode IN ('momo', 'cash')),
  momo_confirmed_at timestamptz,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 140),
  drop_point text NOT NULL DEFAULT 'Parliament House · Main gate',
  handover_code text NOT NULL,
  wrong_code_attempts integer NOT NULL DEFAULT 0 CHECK (wrong_code_attempts BETWEEN 0 AND 3),
  handover_locked boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'placed' CHECK (
    status IN (
      'awaiting_payment', 'placed', 'accepted', 'preparing', 'ready',
      'picked_up', 'at_gate', 'delivered', 'rejected', 'cancelled', 'failed'
    )
  ),
  failure_reason text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orders_user_created_idx ON public.orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_vendor_slot_idx ON public.orders(vendor_id, slot_id);
CREATE INDEX IF NOT EXISTS orders_run_idx ON public.orders(run_id);

-- Rider-safe view excluding handover_code so riders must ask the customer for the 4-digit code
CREATE OR REPLACE VIEW public.rider_run_orders AS
SELECT
  o.id,
  o.order_number,
  o.slot_id,
  o.vendor_id,
  v.name AS vendor_name,
  o.run_id,
  o.rider_id,
  o.items,
  o.food_total_pesewas,
  o.delivery_fee_pesewas,
  o.payment_mode,
  o.notes,
  o.drop_point,
  o.wrong_code_attempts,
  o.handover_locked,
  o.status,
  o.delivered_at,
  o.created_at
FROM public.orders o
JOIN public.vendors v ON v.id = o.vendor_id;

-- Pilot preview orders table (kept strictly separate from live operations)
CREATE TABLE IF NOT EXISTS public.preview_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  vendor_id text NOT NULL REFERENCES public.vendors(id),
  order_number text NOT NULL,
  items jsonb NOT NULL,
  food_total_pesewas integer NOT NULL,
  delivery_fee_pesewas integer NOT NULL DEFAULT 500,
  delivery_window text NOT NULL DEFAULT 'break' CHECK (delivery_window IN ('break', 'outside_break')),
  requested_delivery_time text NOT NULL DEFAULT '',
  assigned_courier_photo_url text,
  payment_mode text NOT NULL CHECK (payment_mode IN ('momo', 'cash')),
  notes text NOT NULL DEFAULT '',
  drop_point text NOT NULL DEFAULT 'Parliament House · Main gate',
  handover_code text NOT NULL,
  status text NOT NULL DEFAULT 'preview',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS preview_orders_user_created_idx ON public.preview_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS preview_orders_vendor_idx ON public.preview_orders(vendor_id);

-- Append-only Order & Financial Audit Trail
CREATE TABLE IF NOT EXISTS public.order_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id) ON DELETE RESTRICT,
  order_number text NOT NULL,
  actor_user_id uuid REFERENCES auth.users(id),
  actor_label text NOT NULL,
  event text NOT NULL,
  reason text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 8. Vendor Weekly Commission Statements, Disputes & Rider Cash Settlements
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id text NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  week_start date NOT NULL,
  week_end date NOT NULL,
  order_count integer NOT NULL DEFAULT 0,
  food_subtotal_pesewas integer NOT NULL DEFAULT 0,
  commission_pesewas integer NOT NULL DEFAULT 0,
  adjustments_pesewas integer NOT NULL DEFAULT 0,
  paid_pesewas integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'partial', 'paid', 'overdue')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  grace_until timestamptz NOT NULL,
  paid_at timestamptz,
  UNIQUE (vendor_id, week_start)
);

CREATE TABLE IF NOT EXISTS public.vendor_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  statement_id uuid NOT NULL REFERENCES public.vendor_statements(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id),
  vendor_id text NOT NULL REFERENCES public.vendors(id),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'upheld', 'adjusted', 'rejected')),
  resolution_note text NOT NULL DEFAULT '',
  decided_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.cash_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.delivery_runs(id) ON DELETE RESTRICT,
  rider_id uuid NOT NULL REFERENCES public.riders(id) ON DELETE RESTRICT,
  vendor_id text NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  expected_food_cash_pesewas integer NOT NULL CHECK (expected_food_cash_pesewas >= 0),
  confirmed_food_cash_pesewas integer,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'mismatch')),
  confirmed_by uuid REFERENCES auth.users(id),
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 9. Ratings & Support Tickets
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  vendor_id text NOT NULL REFERENCES public.vendors(id),
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  category text NOT NULL CHECK (category IN ('missing_item', 'wrong_order', 'food_safety', 'late_run', 'payment', 'other')),
  description text NOT NULL,
  photo_url text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 10. Row-Level Security (RLS) & Column Protection
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lunch_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.riders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_credit_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preview_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

-- Public catalog & open slots
DROP POLICY IF EXISTS "Read available vendors" ON public.vendors;
CREATE POLICY "Read available vendors" ON public.vendors
  FOR SELECT TO anon, authenticated
  USING ((is_open AND billing_status = 'active') OR owner_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Vendors update own kitchen" ON public.vendors;
CREATE POLICY "Vendors update own kitchen" ON public.vendors
  FOR UPDATE TO authenticated
  USING (owner_user_id = auth.uid() OR public.is_admin())
  WITH CHECK (owner_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Read visible menu" ON public.menu_items;
CREATE POLICY "Read visible menu" ON public.menu_items
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vendors v
      WHERE v.id = vendor_id
        AND ((v.is_open AND v.billing_status = 'active') OR v.owner_user_id = auth.uid() OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "Vendors manage own menu items" ON public.menu_items;
CREATE POLICY "Vendors manage own menu items" ON public.menu_items
  FOR ALL TO authenticated
  USING (public.owns_vendor(vendor_id) OR public.is_admin())
  WITH CHECK (public.owns_vendor(vendor_id) OR public.is_admin());

DROP POLICY IF EXISTS "Read lunch slots" ON public.lunch_slots;
CREATE POLICY "Read lunch slots" ON public.lunch_slots
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin manage lunch slots" ON public.lunch_slots;
CREATE POLICY "Admin manage lunch slots" ON public.lunch_slots
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Settings & roles
DROP POLICY IF EXISTS "Read own role" ON public.user_roles;
CREATE POLICY "Read own role" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Admin manage roles" ON public.user_roles;
CREATE POLICY "Admin manage roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Read settings" ON public.admin_settings;
CREATE POLICY "Read settings" ON public.admin_settings
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin update settings" ON public.admin_settings;
CREATE POLICY "Admin update settings" ON public.admin_settings
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Carts
DROP POLICY IF EXISTS "Read own cart" ON public.customer_carts;
CREATE POLICY "Read own cart" ON public.customer_carts FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Create own cart" ON public.customer_carts;
CREATE POLICY "Create own cart" ON public.customer_carts FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Update own cart" ON public.customer_carts;
CREATE POLICY "Update own cart" ON public.customer_carts FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Delete own cart" ON public.customer_carts;
CREATE POLICY "Delete own cart" ON public.customer_carts FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Preview orders
DROP POLICY IF EXISTS "Read own preview orders" ON public.preview_orders;
CREATE POLICY "Read own preview orders" ON public.preview_orders
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- Live orders (Riders intentionally do NOT get direct SELECT on orders.handover_code; use rider_run_orders view)
DROP POLICY IF EXISTS "Customer or vendor or admin read orders" ON public.orders;
CREATE POLICY "Customer or vendor or admin read orders" ON public.orders
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.owns_vendor(vendor_id) OR public.is_admin());

-- Riders & ledger
DROP POLICY IF EXISTS "Rider read own profile" ON public.riders;
CREATE POLICY "Rider read own profile" ON public.riders
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Rider read own ledger" ON public.rider_ledger_entries;
CREATE POLICY "Rider read own ledger" ON public.rider_ledger_entries
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.riders r WHERE r.id = rider_id AND r.user_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Rider read own runs" ON public.delivery_runs;
CREATE POLICY "Rider read own runs" ON public.delivery_runs
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.riders r WHERE r.id = rider_id AND r.user_id = auth.uid())
    OR (status = 'offered' AND public.current_user_role() = 'rider')
    OR public.is_admin()
  );

-- Statements, disputes, audit log
DROP POLICY IF EXISTS "Vendor or admin read statements" ON public.vendor_statements;
CREATE POLICY "Vendor or admin read statements" ON public.vendor_statements
  FOR SELECT TO authenticated
  USING (public.owns_vendor(vendor_id) OR public.is_admin());

DROP POLICY IF EXISTS "Vendor or admin read disputes" ON public.vendor_disputes;
CREATE POLICY "Vendor or admin read disputes" ON public.vendor_disputes
  FOR SELECT TO authenticated
  USING (public.owns_vendor(vendor_id) OR public.is_admin());

DROP POLICY IF EXISTS "Admin read audit log" ON public.order_audit_log;
CREATE POLICY "Admin read audit log" ON public.order_audit_log
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Grants
GRANT SELECT ON public.vendors, public.menu_items, public.lunch_slots TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_carts TO authenticated;
GRANT SELECT ON public.preview_orders, public.orders, public.rider_run_orders, public.riders, public.rider_ledger_entries, public.delivery_runs, public.vendor_statements, public.vendor_disputes, public.order_audit_log, public.admin_settings, public.user_roles TO authenticated;
GRANT UPDATE ON public.vendors TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.menu_items TO authenticated;

-- -----------------------------------------------------------------------------
-- 11. Atomic Server-Side RPCs (Money, Cut-off, Handover, Ledger)
-- -----------------------------------------------------------------------------

-- 11a. Place live scheduled order (server-priced, slot cut-off + capacity enforced, commission snapshotted)
CREATE OR REPLACE FUNCTION public.place_order(
  p_slot_id uuid,
  p_items jsonb,
  p_notes text,
  p_payment_mode text
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  cfg public.admin_settings;
  slot public.lunch_slots;
  slot_order_count integer;
  line jsonb;
  item public.menu_items;
  vendor_rec public.vendors;
  selected_vendor_id text;
  subtotal integer := 0;
  qty integer;
  normalized jsonb := '[]'::jsonb;
  order_no text;
  code_4 text;
  initial_status text;
  created_order public.orders;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to place an order'; END IF;
  SELECT * INTO cfg FROM public.admin_settings WHERE id = 'default';
  SELECT * INTO slot FROM public.lunch_slots WHERE id = p_slot_id FOR SHARE;
  IF NOT FOUND OR slot.status <> 'open' THEN
    RAISE EXCEPTION 'Lunch slot is closed';
  END IF;
  IF now() >= slot.cutoff_at THEN
    RAISE EXCEPTION 'Order cut-off has passed for this slot';
  END IF;
  SELECT count(*) INTO slot_order_count FROM public.orders WHERE slot_id = p_slot_id AND status NOT IN ('cancelled', 'rejected');
  IF slot_order_count >= slot.max_orders_per_slot THEN
    RAISE EXCEPTION 'This lunch slot has reached maximum capacity';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 20 THEN
    RAISE EXCEPTION 'Choose between 1 and 20 menu lines';
  END IF;
  IF char_length(p_notes) > 140 OR p_payment_mode NOT IN ('momo', 'cash') THEN
    RAISE EXCEPTION 'Invalid checkout details';
  END IF;

  FOR line IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    qty := (line->>'quantity')::integer;
    IF qty IS NULL OR qty < 1 OR qty > 20 THEN
      RAISE EXCEPTION 'Quantity must be between 1 and 20';
    END IF;
    SELECT m.* INTO item
    FROM public.menu_items m
    WHERE m.id = line->>'id' AND m.available
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This item is no longer available';
    END IF;
    IF item.stock_limit IS NOT NULL AND (item.sold_count + qty) > item.stock_limit THEN
      RAISE EXCEPTION 'Insufficient stock remaining for %', item.name;
    END IF;
    SELECT * INTO vendor_rec FROM public.vendors WHERE id = item.vendor_id AND is_open AND billing_status = 'active';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This kitchen is currently closed or paused';
    END IF;
    IF selected_vendor_id IS NOT NULL AND selected_vendor_id <> item.vendor_id THEN
      RAISE EXCEPTION 'Order from one kitchen at a time';
    END IF;
    selected_vendor_id := item.vendor_id;
    subtotal := subtotal + item.price_pesewas * qty;
    normalized := normalized || jsonb_build_array(
      jsonb_build_object('id', item.id, 'name', item.name, 'quantity', qty, 'price_pesewas', item.price_pesewas)
    );
    UPDATE public.menu_items SET sold_count = sold_count + qty WHERE id = item.id;
  END LOOP;

  IF p_payment_mode = 'cash' AND subtotal > cfg.rider_cash_cap_pesewas THEN
    RAISE EXCEPTION 'Cash food orders cannot exceed GH¢%.2f', cfg.rider_cash_cap_pesewas / 100.0;
  END IF;

  order_no := 'CH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  code_4 := lpad(floor(random() * 10000)::text, 4, '0');
  initial_status := CASE WHEN p_payment_mode = 'momo' THEN 'awaiting_payment' ELSE 'placed' END;

  INSERT INTO public.orders (
    order_number, slot_id, user_id, vendor_id, items, food_total_pesewas,
    delivery_fee_pesewas, commission_bps_snapshot, payment_mode, notes,
    drop_point, handover_code, status
  )
  VALUES (
    order_no, p_slot_id, uid, selected_vendor_id, normalized, subtotal,
    cfg.delivery_fee_pesewas, vendor_rec.commission_bps, p_payment_mode, p_notes,
    slot.drop_point, code_4, initial_status
  )
  RETURNING * INTO created_order;

  INSERT INTO public.order_audit_log (order_id, order_number, actor_user_id, actor_label, event, reason)
  VALUES (created_order.id, order_no, uid, 'Customer', 'order_placed', format('Food %s + delivery %s (%s)', subtotal, cfg.delivery_fee_pesewas, p_payment_mode));

  DELETE FROM public.customer_carts WHERE user_id = uid;
  RETURN created_order;
END;
$$;

-- 11b. Accept batch run atomically (Rider Credit threshold + service charge reserve + GH¢300 COD cap)
CREATE OR REPLACE FUNCTION public.accept_delivery_run(p_run_id uuid)
RETURNS public.delivery_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  cfg public.admin_settings;
  rider_rec public.riders;
  run_rec public.delivery_runs;
  reserve_amt integer;
  new_avail integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO cfg FROM public.admin_settings WHERE id = 'default';
  SELECT * INTO rider_rec FROM public.riders WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND OR rider_rec.status <> 'approved' THEN
    RAISE EXCEPTION 'Approved rider account required';
  END IF;

  SELECT * INTO run_rec FROM public.delivery_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND OR run_rec.status <> 'offered' OR now() > run_rec.expires_at THEN
    RAISE EXCEPTION 'Run offer is no longer available';
  END IF;

  IF (rider_rec.cash_held_pesewas + run_rec.total_cod_food_pesewas) > cfg.rider_cash_cap_pesewas THEN
    RAISE EXCEPTION 'Accepting this run would exceed the GH¢300.00 vendor cash cap';
  END IF;

  reserve_amt := run_rec.order_count * cfg.service_charge_pesewas;
  IF rider_rec.available_credit_pesewas < cfg.rider_min_online_pesewas OR rider_rec.available_credit_pesewas < reserve_amt THEN
    RAISE EXCEPTION 'Insufficient available Rider Credit. Add credit before accepting.';
  END IF;

  new_avail := rider_rec.available_credit_pesewas - reserve_amt;

  UPDATE public.riders
  SET available_credit_pesewas = new_avail,
      reserved_credit_pesewas = reserved_credit_pesewas + reserve_amt
  WHERE id = rider_rec.id;

  INSERT INTO public.rider_ledger_entries (rider_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason, created_by)
  VALUES (rider_rec.id, 'run_reserve', -reserve_amt, new_avail, run_rec.run_number, format('Reserved %s orders x %s pesewas', run_rec.order_count, cfg.service_charge_pesewas), uid);

  UPDATE public.delivery_runs
  SET rider_id = rider_rec.id, status = 'accepted', accepted_at = now(), total_service_charge_pesewas = reserve_amt
  WHERE id = run_rec.id
  RETURNING * INTO run_rec;

  UPDATE public.orders SET rider_id = rider_rec.id WHERE run_id = run_rec.id;
  RETURN run_rec;
END;
$$;

-- 11c. Server-side 4-digit handover code verification with 3-attempt lock & service charge settlement
CREATE OR REPLACE FUNCTION public.verify_handover(p_order_id uuid, p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  cfg public.admin_settings;
  rider_rec public.riders;
  ord public.orders;
  next_attempts integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO cfg FROM public.admin_settings WHERE id = 'default';
  SELECT * INTO rider_rec FROM public.riders WHERE user_id = uid FOR UPDATE;
  SELECT * INTO ord FROM public.orders WHERE id = p_order_id FOR UPDATE;

  IF NOT FOUND OR rider_rec.id IS NULL OR ord.rider_id <> rider_rec.id THEN
    RAISE EXCEPTION 'Order not assigned to your rider account';
  END IF;
  IF ord.handover_locked THEN
    RAISE EXCEPTION 'Order is locked after 3 wrong code attempts. Coordinator approval required.';
  END IF;
  IF ord.status = 'delivered' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'delivered', 'attempts', ord.wrong_code_attempts);
  END IF;

  IF trim(p_code) = ord.handover_code THEN
    UPDATE public.orders
    SET status = 'delivered', delivered_at = now()
    WHERE id = ord.id;

    UPDATE public.riders
    SET reserved_credit_pesewas = GREATEST(0, reserved_credit_pesewas - cfg.service_charge_pesewas),
        cash_held_pesewas = cash_held_pesewas + CASE WHEN ord.payment_mode = 'cash' THEN ord.food_total_pesewas ELSE 0 END
    WHERE id = rider_rec.id;

    INSERT INTO public.rider_ledger_entries (rider_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason, created_by)
    VALUES (rider_rec.id, 'delivery_settle', 0, rider_rec.available_credit_pesewas, ord.order_number, 'Handover verified; reserved service charge settled', uid);

    INSERT INTO public.order_audit_log (order_id, order_number, actor_user_id, actor_label, event, reason)
    VALUES (ord.id, ord.order_number, uid, rider_rec.full_name, 'handover_verified', '4-digit code verified at gate');

    RETURN jsonb_build_object('ok', true, 'status', 'delivered');
  END IF;

  next_attempts := ord.wrong_code_attempts + 1;
  UPDATE public.orders
  SET wrong_code_attempts = next_attempts,
      handover_locked = (next_attempts >= 3)
  WHERE id = ord.id;

  IF next_attempts >= 3 THEN
    INSERT INTO public.order_audit_log (order_id, order_number, actor_user_id, actor_label, event, reason)
    VALUES (ord.id, ord.order_number, uid, rider_rec.full_name, 'handover_locked', '3 wrong 4-digit handover attempts');
  END IF;

  RETURN jsonb_build_object(
    'ok', false,
    'locked', next_attempts >= 3,
    'attempts', next_attempts,
    'remaining', GREATEST(0, 3 - next_attempts)
  );
END;
$$;

-- 11d. Idempotent Rider Credit top-up (webhook-safe, capped at GH¢300)
CREATE OR REPLACE FUNCTION public.confirm_rider_topup(
  p_rider_id uuid,
  p_amount_pesewas integer,
  p_idempotency_key text,
  p_provider_ref text
)
RETURNS public.rider_ledger_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cfg public.admin_settings;
  rider_rec public.riders;
  existing_entry public.rider_ledger_entries;
  new_avail integer;
  created_entry public.rider_ledger_entries;
BEGIN
  SELECT * INTO existing_entry FROM public.rider_ledger_entries WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN existing_entry; END IF;

  SELECT * INTO cfg FROM public.admin_settings WHERE id = 'default';
  SELECT * INTO rider_rec FROM public.riders WHERE id = p_rider_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rider not found'; END IF;
  IF p_amount_pesewas < cfg.rider_min_topup_pesewas THEN
    RAISE EXCEPTION 'Minimum top-up is GH¢%.2f', cfg.rider_min_topup_pesewas / 100.0;
  END IF;
  IF (rider_rec.available_credit_pesewas + p_amount_pesewas) > cfg.rider_credit_cap_pesewas THEN
    RAISE EXCEPTION 'Top-up exceeds maximum GH¢%.2f balance cap', cfg.rider_credit_cap_pesewas / 100.0;
  END IF;

  new_avail := rider_rec.available_credit_pesewas + p_amount_pesewas;
  UPDATE public.riders SET available_credit_pesewas = new_avail WHERE id = rider_rec.id;

  INSERT INTO public.rider_ledger_entries (rider_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, idempotency_key, reason)
  VALUES (rider_rec.id, 'topup', p_amount_pesewas, new_avail, p_provider_ref, p_idempotency_key, 'MoMo Rider Credit top-up confirmed')
  RETURNING * INTO created_entry;

  RETURN created_entry;
END;
$$;

-- 11e. Preview order RPC (used by pilot preview mode)
CREATE OR REPLACE FUNCTION public.place_preview_order(p_items jsonb, p_notes text, p_payment_mode text)
RETURNS public.preview_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  line jsonb;
  item public.menu_items;
  vendor text;
  subtotal integer := 0;
  qty integer;
  normalized jsonb := '[]'::jsonb;
  result public.preview_orders;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to save your preview order'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 20 THEN
    RAISE EXCEPTION 'Choose between 1 and 20 menu lines';
  END IF;
  IF char_length(p_notes) > 140 OR p_payment_mode NOT IN ('momo', 'cash') THEN
    RAISE EXCEPTION 'Invalid checkout details';
  END IF;

  FOR line IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    qty := (line->>'quantity')::integer;
    IF qty IS NULL OR qty < 1 OR qty > 20 THEN
      RAISE EXCEPTION 'Quantity must be between 1 and 20';
    END IF;
    SELECT m.* INTO item
    FROM public.menu_items m
    JOIN public.vendors v ON v.id = m.vendor_id
    WHERE m.id = line->>'id' AND m.available AND v.is_open AND v.billing_status = 'active' AND v.is_demo;
    IF NOT FOUND THEN RAISE EXCEPTION 'This item is no longer available'; END IF;
    IF vendor IS NOT NULL AND vendor <> item.vendor_id THEN
      RAISE EXCEPTION 'Order from one vendor at a time';
    END IF;
    vendor := item.vendor_id;
    subtotal := subtotal + item.price_pesewas * qty;
    normalized := normalized || jsonb_build_array(
      jsonb_build_object('id', item.id, 'name', item.name, 'quantity', qty, 'price_pesewas', item.price_pesewas)
    );
  END LOOP;

  IF p_payment_mode = 'cash' AND subtotal > 30000 THEN
    RAISE EXCEPTION 'Cash food orders cannot exceed GH¢300.00';
  END IF;

  INSERT INTO public.preview_orders (user_id, vendor_id, order_number, items, food_total_pesewas, payment_mode, notes, handover_code)
  VALUES (uid, vendor, 'CH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)), normalized, subtotal, p_payment_mode, p_notes, lpad(floor(random() * 10000)::text, 4, '0'))
  RETURNING * INTO result;

  DELETE FROM public.customer_carts WHERE user_id = uid;
  RETURN result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.place_preview_order(jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_preview_order(jsonb, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.place_order(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, jsonb, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_delivery_run(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_delivery_run(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_handover(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_handover(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_rider_topup(uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_rider_topup(uuid, integer, text, text) TO service_role;

-- -----------------------------------------------------------------------------
-- 12. Initial Seed Data (Demo Kitchens, Menu Items, and Today's Lunch Slot)
-- -----------------------------------------------------------------------------
INSERT INTO public.vendors (id, name, description, cuisine, momo_number, rating, review_count, menu_mode, is_demo)
VALUES
  ('efua', 'Auntie Efua’s Kitchen', 'Home-style favourites, made with love.', 'Ghanaian · Rice & stews', '024 555 0101', 4.9, 128, 'daily', true),
  ('waakye', 'The Waakye Spot', 'Your favourite waakye, all the trimmings.', 'Ghanaian · Waakye', '024 555 0102', 4.8, 96, 'weekly', true),
  ('mama', 'Mama’s Chop Bar', 'Good soup. Real comfort.', 'Ghanaian · Local dishes', '024 555 0103', 4.7, 84, 'daily', true),
  ('grill', 'Osu Grill House', 'Fresh off the grill, full of flavour.', 'Ghanaian · Grills', '024 555 0104', 4.8, 112, 'weekly', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.menu_items (id, vendor_id, name, description, price_pesewas, category, image_key)
VALUES
  ('jollof', 'efua', 'Jollof & grilled chicken', 'Smoky jollof rice, grilled chicken, fried plantain and a fresh side salad.', 4000, 'Rice dishes', 'jollof'),
  ('plantain', 'efua', 'Jollof & plantain', 'Our signature jollof with golden fried plantain and fresh vegetables.', 3000, 'Rice dishes', 'jollof'),
  ('waakye-special', 'waakye', 'Waakye special', 'Rice and beans, egg, spaghetti, fish and our signature shito.', 3500, 'Waakye', 'waakye'),
  ('waakye-egg', 'waakye', 'Waakye & egg', 'Classic waakye, boiled egg, spaghetti and rich pepper sauce.', 2500, 'Waakye', 'waakye'),
  ('fufu', 'mama', 'Fufu & light soup', 'Freshly pounded fufu in fragrant light soup with tender chicken.', 4500, 'Local dishes', 'fufu'),
  ('banku', 'grill', 'Banku & grilled tilapia', 'Soft banku, whole grilled tilapia and fresh pepper sauce.', 5500, 'Grills', 'banku')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.lunch_slots (slot_date, cutoff_at, handover_at, status)
VALUES (
  CURRENT_DATE,
  (CURRENT_DATE::text || ' 11:30:00+00')::timestamptz,
  (CURRENT_DATE::text || ' 12:30:00+00')::timestamptz,
  'open'
)
ON CONFLICT (slot_date) DO NOTHING;
