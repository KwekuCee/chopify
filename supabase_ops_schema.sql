-- Chopify / ChopGate Connected Operations Schema Update for Supabase
-- Run this script in your Supabase Dashboard -> SQL Editor to upgrade your database
-- with handover points, direct office delivery, couriers, mNotify BMS SMS dispatch logs,
-- vendor shop Google Maps coordinates, finances/settlements, incidents, and audit trails.

-- 1. Extend public.vendors with owner contact, MoMo details, and Google Maps coordinates
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS owner_user_id uuid,
  ADD COLUMN IF NOT EXISTS owner_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS momo_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS momo_account_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shop_address text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shop_place_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shop_lat double precision,
  ADD COLUMN IF NOT EXISTS shop_lng double precision,
  ADD COLUMN IF NOT EXISTS menu_mode text NOT NULL DEFAULT 'daily' CHECK (menu_mode IN ('daily', 'weekly')),
  ADD COLUMN IF NOT EXISTS daily_capacity integer NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS opening_hours text NOT NULL DEFAULT '08:00 - 15:00',
  ADD COLUMN IF NOT EXISTS hygiene_cert_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS hygiene_cert_expiry date,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 2. Extend public.menu_items with daily slot capacity (stock_limit) and weekly day schedule
ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS stock_limit integer,
  ADD COLUMN IF NOT EXISTS available_days jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 3. Handover points configured by Admin
CREATE TABLE IF NOT EXISTS public.handover_points (
  id text PRIMARY KEY,
  name text NOT NULL,
  area text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.handover_points TO anon, authenticated;
GRANT ALL ON public.handover_points TO service_role;
ALTER TABLE public.handover_points ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'handover_points' AND policyname = 'Read active handover points'
  ) THEN
    CREATE POLICY "Read active handover points" ON public.handover_points
      FOR SELECT TO anon, authenticated USING (active = true);
  END IF;
END $$;

INSERT INTO public.handover_points (id, name, area, instructions, active)
VALUES
  ('hp-main-gate', 'Parliament House · Main gate', 'Parliament House Complex', 'Meet your courier at the main pedestrian security bay between 12:25 PM and 12:40 PM.', true),
  ('hp-job-600', 'Job 600 · Ground Floor Reception', 'Parliament Annex (Job 600)', 'Courier checks in at the Job 600 front security desk for quick lunch handover.', true),
  ('hp-ministries', 'Ministries Enclave · Tower Forecourt', 'Ministries / Ridge', 'Collect at the shaded canopy beside the visitor reception gate.', true)
ON CONFLICT (id) DO NOTHING;

-- 4. Platform & maintenance settings (singleton id = 1)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  slot_open boolean NOT NULL DEFAULT true,
  maintenance_mode boolean NOT NULL DEFAULT false,
  maintenance_banner text NOT NULL DEFAULT 'Scheduled platform maintenance is in progress.',
  announcement_banner text NOT NULL DEFAULT '',
  allow_office_delivery boolean NOT NULL DEFAULT true,
  office_delivery_note text NOT NULL DEFAULT 'Enter your office building, floor, room, and mobile number.',
  cutoff_label text NOT NULL DEFAULT '11:30 AM',
  handover_label text NOT NULL DEFAULT '12:30 PM',
  delivery_fee_pesewas integer NOT NULL DEFAULT 500 CHECK (delivery_fee_pesewas >= 0),
  service_charge_pesewas integer NOT NULL DEFAULT 150 CHECK (service_charge_pesewas >= 0),
  courier_min_credit_pesewas integer NOT NULL DEFAULT 1500 CHECK (courier_min_credit_pesewas >= 0),
  courier_cash_cap_pesewas integer NOT NULL DEFAULT 30000 CHECK (courier_cash_cap_pesewas >= 0),
  max_orders_per_run integer NOT NULL DEFAULT 20 CHECK (max_orders_per_run >= 1),
  max_orders_per_slot integer NOT NULL DEFAULT 60 CHECK (max_orders_per_slot >= 1),
  notify_sender_id text NOT NULL DEFAULT 'Chopify',
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.platform_settings TO anon, authenticated;
GRANT ALL ON public.platform_settings TO service_role;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_settings' AND policyname = 'Read platform settings'
  ) THEN
    CREATE POLICY "Read platform settings" ON public.platform_settings
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

INSERT INTO public.platform_settings (id, delivery_fee_pesewas, courier_min_credit_pesewas)
VALUES (1, 500, 1500)
ON CONFLICT (id) DO UPDATE
SET delivery_fee_pesewas = 500,
    courier_min_credit_pesewas = 1500,
    updated_at = now();

-- 5. Portal accounts & role onboarding (Customer, Vendor, Courier)
CREATE TABLE IF NOT EXISTS public.portal_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid,
  role text NOT NULL CHECK (role IN ('customer', 'vendor', 'courier', 'admin')),
  full_name text NOT NULL DEFAULT '',
  full_name_locked boolean NOT NULL DEFAULT false,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  password_hash text,
  password_set boolean NOT NULL DEFAULT false,
  profile_completed boolean NOT NULL DEFAULT false,
  onboarding_status text NOT NULL DEFAULT 'temporary' CHECK (onboarding_status IN ('temporary', 'active')),
  welcome_email_sent_at timestamptz,
  default_drop_point text NOT NULL DEFAULT 'Parliament House · Main gate',
  saved_office_address text NOT NULL DEFAULT '',
  customer_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  vendor_profile jsonb,
  courier_profile jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Safe column upgrades if portal_accounts already existed from an earlier version
ALTER TABLE public.portal_accounts
  ADD COLUMN IF NOT EXISTS auth_user_id uuid,
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS welcome_email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS default_drop_point text NOT NULL DEFAULT 'Parliament House · Main gate',
  ADD COLUMN IF NOT EXISTS saved_office_address text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS customer_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS vendor_profile jsonb,
  ADD COLUMN IF NOT EXISTS courier_profile jsonb;

CREATE INDEX IF NOT EXISTS portal_accounts_phone_role_idx ON public.portal_accounts (role, phone);
CREATE UNIQUE INDEX IF NOT EXISTS portal_accounts_role_phone_uidx
  ON public.portal_accounts (role, phone)
  WHERE phone <> '';
CREATE UNIQUE INDEX IF NOT EXISTS portal_accounts_role_email_uidx
  ON public.portal_accounts (role, lower(email))
  WHERE email <> '';

ALTER TABLE public.portal_accounts ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.portal_accounts TO service_role;
GRANT SELECT, UPDATE ON public.portal_accounts TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'portal_accounts' AND policyname = 'Read own portal account'
  ) THEN
    CREATE POLICY "Read own portal account" ON public.portal_accounts
      FOR SELECT TO authenticated USING (auth_user_id = (SELECT auth.uid()));
  END IF;
END $$;

-- 5b. Persistent SMS OTP challenges for phone registration
CREATE TABLE IF NOT EXISTS public.otp_challenges (
  challenge_key text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('customer', 'vendor', 'courier')),
  phone text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  salt text NOT NULL,
  code_hash text NOT NULL,
  expires_at bigint NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  locked_until bigint,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.otp_challenges TO service_role;

-- 5c. Persistent Admin Authenticator (TOTP 2FA) state & recovery passcode
CREATE TABLE IF NOT EXISTS public.admin_auth_settings (
  id text PRIMARY KEY DEFAULT 'admin' CHECK (id = 'admin'),
  username text NOT NULL DEFAULT 'admin',
  totp_secret_base32 text NOT NULL,
  enrolled boolean NOT NULL DEFAULT false,
  last_used_step bigint,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until bigint,
  recovery_passcode_hash text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_auth_settings ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.admin_auth_settings TO service_role;

-- 6. Couriers & Courier Credit Ledger
CREATE TABLE IF NOT EXISTS public.couriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES public.portal_accounts(id) ON DELETE SET NULL,
  user_id uuid,
  full_name text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL DEFAULT '',
  vehicle_type text NOT NULL DEFAULT 'motorbike',
  plate_number text NOT NULL DEFAULT '',
  ghana_card_id text NOT NULL DEFAULT '',
  momo_number text NOT NULL DEFAULT '',
  guarantor_name text NOT NULL DEFAULT '',
  guarantor_phone text NOT NULL DEFAULT '',
  preferred_zone text NOT NULL DEFAULT 'Parliament House',
  profile_photo_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
  credit_balance_pesewas integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.couriers
  ADD COLUMN IF NOT EXISTS profile_photo_url text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS couriers_status_idx ON public.couriers (status);
CREATE UNIQUE INDEX IF NOT EXISTS couriers_account_id_uidx
  ON public.couriers (account_id)
  WHERE account_id IS NOT NULL;
ALTER TABLE public.couriers ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.couriers TO service_role;
GRANT SELECT ON public.couriers TO authenticated;

CREATE TABLE IF NOT EXISTS public.courier_credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES public.couriers(id) ON DELETE CASCADE,
  entry_type text NOT NULL CHECK (entry_type IN ('topup', 'run_reserve', 'delivery_settle', 'reserve_release', 'refund_debit', 'admin_adjustment')),
  amount_pesewas integer NOT NULL,
  balance_after_pesewas integer NOT NULL,
  reference_id text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.courier_credit_ledger ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.courier_credit_ledger TO service_role;
GRANT SELECT ON public.courier_credit_ledger TO authenticated;

-- 7. Extend public.preview_orders (connected operational fields)
ALTER TABLE public.preview_orders
  ALTER COLUMN delivery_fee_pesewas SET DEFAULT 500;

ALTER TABLE public.preview_orders
  ADD COLUMN IF NOT EXISTS delivery_type text NOT NULL DEFAULT 'handover_point' CHECK (delivery_type IN ('handover_point', 'office')),
  ADD COLUMN IF NOT EXISTS handover_point_id text REFERENCES public.handover_points(id),
  ADD COLUMN IF NOT EXISTS office_address text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS delivery_contact_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS delivery_window text NOT NULL DEFAULT 'break' CHECK (delivery_window IN ('break', 'outside_break')),
  ADD COLUMN IF NOT EXISTS requested_delivery_time text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS momo_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vendor_cash_settled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS assigned_courier_id uuid REFERENCES public.couriers(id),
  ADD COLUMN IF NOT EXISTS assigned_courier_photo_url text,
  ADD COLUMN IF NOT EXISTS failed_handover_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commission_bps_snapshot integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS customer_rating integer CHECK (customer_rating BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS rating_comment text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS preview_orders_status_idx ON public.preview_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS preview_orders_courier_idx ON public.preview_orders (assigned_courier_id);

-- 8. mNotify BMS SMS Dispatch Alerts
CREATE TABLE IF NOT EXISTS public.sms_dispatch_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.preview_orders(id) ON DELETE SET NULL,
  order_number text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  recipient_count integer NOT NULL DEFAULT 0,
  recipients_masked jsonb NOT NULL DEFAULT '[]'::jsonb,
  channel text NOT NULL CHECK (channel IN ('notify', 'preview')),
  campaign_id text,
  credit_left integer,
  provider_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.sms_dispatch_alerts ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.sms_dispatch_alerts TO service_role;

-- 9. Weekly Vendor Settlements, Incidents & Audit Log
CREATE TABLE IF NOT EXISTS public.vendor_settlements (
  vendor_id text PRIMARY KEY REFERENCES public.vendors(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'accruing' CHECK (status IN ('accruing', 'issued', 'paid', 'grace', 'paused')),
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.financial_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('refund', 'payout', 'bonus', 'penalty')),
  target_name text NOT NULL,
  amount_pesewas integer NOT NULL CHECK (amount_pesewas > 0),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ops_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket text NOT NULL UNIQUE,
  category text NOT NULL,
  summary text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ops_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor text NOT NULL,
  order_number text NOT NULL,
  event text NOT NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vendor_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_audit_log ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.vendor_settlements, public.financial_adjustments, public.ops_incidents, public.ops_audit_log TO service_role;

-- 10. Server-priced connected checkout RPC (supports Handover Points, Office Delivery & Outside-Break Pooling)
CREATE OR REPLACE FUNCTION public.outside_break_delivery_fee_pesewas(outside_break_count integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN GREATEST(1, COALESCE(outside_break_count, 1)) >= 7 THEN 600
    WHEN GREATEST(1, COALESCE(outside_break_count, 1)) >= 4 THEN 700
    ELSE 800
  END;
$$;

CREATE OR REPLACE FUNCTION public.place_connected_order(
  p_items jsonb,
  p_notes text,
  p_payment_mode text,
  p_delivery_type text DEFAULT 'handover_point',
  p_handover_point_id text DEFAULT 'hp-main-gate',
  p_office_address text DEFAULT '',
  p_delivery_contact_phone text DEFAULT '',
  p_delivery_window text DEFAULT 'break',
  p_requested_delivery_time text DEFAULT ''
)
RETURNS public.preview_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  cfg public.platform_settings;
  hp public.handover_points;
  line jsonb;
  item public.menu_items;
  vnd public.vendors;
  vendor text;
  subtotal integer := 0;
  qty integer;
  normalized jsonb := '[]'::jsonb;
  resolved_drop text := 'Parliament House · Main gate';
  resolved_window text := CASE WHEN p_delivery_window = 'outside_break' THEN 'outside_break' ELSE 'break' END;
  resolved_time text := trim(COALESCE(p_requested_delivery_time, ''));
  outside_pool_count integer := 0;
  resolved_fee integer := 500;
  result public.preview_orders;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in to place your lunch order'; END IF;
  SELECT * INTO cfg FROM public.platform_settings WHERE id = 1;
  IF cfg.maintenance_mode THEN RAISE EXCEPTION '%', cfg.maintenance_banner; END IF;
  IF NOT cfg.slot_open THEN RAISE EXCEPTION 'Lunch slots are currently closed.'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 20 THEN
    RAISE EXCEPTION 'Choose between 1 and 20 menu lines';
  END IF;
  IF char_length(p_notes) > 140 OR p_payment_mode NOT IN ('momo', 'cash') THEN
    RAISE EXCEPTION 'Invalid checkout details';
  END IF;
  IF p_delivery_type = 'office' THEN
    IF NOT cfg.allow_office_delivery THEN RAISE EXCEPTION 'Office delivery is disabled'; END IF;
    IF char_length(trim(p_office_address)) < 4 THEN RAISE EXCEPTION 'Enter office building and floor'; END IF;
    resolved_drop := 'Office · ' || trim(p_office_address);
  ELSE
    SELECT * INTO hp FROM public.handover_points WHERE id = p_handover_point_id AND active = true;
    IF NOT FOUND THEN
      SELECT * INTO hp FROM public.handover_points WHERE active = true LIMIT 1;
    END IF;
    IF FOUND THEN resolved_drop := hp.name; END IF;
  END IF;

  FOR line IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    qty := (line->>'quantity')::integer;
    IF qty IS NULL OR qty < 1 OR qty > 20 THEN RAISE EXCEPTION 'Quantity must be between 1 and 20'; END IF;
    SELECT m.* INTO item FROM public.menu_items m
      JOIN public.vendors v ON v.id = m.vendor_id
      WHERE m.id = line->>'id' AND m.available AND v.is_open AND v.billing_status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'This item is no longer available'; END IF;
    IF vendor IS NOT NULL AND vendor <> item.vendor_id THEN RAISE EXCEPTION 'Order from one vendor at a time'; END IF;
    vendor := item.vendor_id;
    subtotal := subtotal + item.price_pesewas * qty;
    normalized := normalized || jsonb_build_array(jsonb_build_object('id', item.id, 'name', item.name, 'quantity', qty, 'price_pesewas', item.price_pesewas));
  END LOOP;

  SELECT * INTO vnd FROM public.vendors WHERE id = vendor;
  IF p_payment_mode = 'cash' AND subtotal > cfg.courier_cash_cap_pesewas THEN
    RAISE EXCEPTION 'Cash food orders exceed the courier cash carrying cap';
  END IF;

  IF resolved_window = 'outside_break' THEN
    SELECT count(*) + 1 INTO outside_pool_count
    FROM public.preview_orders
    WHERE delivery_window = 'outside_break'
      AND status <> 'cancelled'
      AND created_at::date = CURRENT_DATE;
    resolved_fee := public.outside_break_delivery_fee_pesewas(outside_pool_count);
    UPDATE public.preview_orders
    SET delivery_fee_pesewas = resolved_fee,
        updated_at = now()
    WHERE delivery_window = 'outside_break'
      AND status <> 'cancelled'
      AND created_at::date = CURRENT_DATE;
  ELSE
    resolved_fee := cfg.delivery_fee_pesewas;
  END IF;

  INSERT INTO public.preview_orders (
    user_id, vendor_id, order_number, items, food_total_pesewas, delivery_fee_pesewas,
    delivery_window, requested_delivery_time,
    payment_mode, momo_confirmed, notes, delivery_type, handover_point_id, drop_point,
    office_address, delivery_contact_phone, handover_code, status, commission_bps_snapshot
  )
  VALUES (
    uid, vendor, 'CH-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    normalized, subtotal, resolved_fee,
    resolved_window, resolved_time,
    p_payment_mode, (p_payment_mode = 'cash'),
    p_notes, p_delivery_type, CASE WHEN p_delivery_type = 'handover_point' THEN hp.id ELSE NULL END,
    resolved_drop, CASE WHEN p_delivery_type = 'office' THEN trim(p_office_address) ELSE '' END,
    trim(p_delivery_contact_phone), lpad(floor(random() * 10000)::text, 4, '0'),
    CASE WHEN p_payment_mode = 'momo' THEN 'awaiting_payment' ELSE 'placed' END,
    COALESCE(vnd.commission_bps, 1000)
  )
  RETURNING * INTO result;

  DELETE FROM public.customer_carts WHERE user_id = uid;
  RETURN result;
END;
$$;

DROP FUNCTION IF EXISTS public.place_connected_order(jsonb, text, text, text, text, text, text);
REVOKE EXECUTE ON FUNCTION public.place_connected_order(jsonb, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_connected_order(jsonb, text, text, text, text, text, text, text, text) TO authenticated;

-- 11. Supabase Storage buckets for low-data WebP dish & courier photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'menu-images',
    'menu-images',
    true,
    5242880,
    ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/gif']
  ),
  (
    'courier-avatars',
    'courier-avatars',
    true,
    2097152,
    ARRAY['image/webp', 'image/jpeg', 'image/png']
  )
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public read menu-images'
  ) THEN
    CREATE POLICY "Public read menu-images" ON storage.objects
      FOR SELECT TO anon, authenticated USING (bucket_id = 'menu-images');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Service role manage menu-images'
  ) THEN
    CREATE POLICY "Service role manage menu-images" ON storage.objects
      FOR ALL TO service_role USING (bucket_id = 'menu-images') WITH CHECK (bucket_id = 'menu-images');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Public read courier-avatars'
  ) THEN
    CREATE POLICY "Public read courier-avatars" ON storage.objects
      FOR SELECT TO anon, authenticated USING (bucket_id = 'courier-avatars');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'Service role manage courier-avatars'
  ) THEN
    CREATE POLICY "Service role manage courier-avatars" ON storage.objects
      FOR ALL TO service_role USING (bucket_id = 'courier-avatars') WITH CHECK (bucket_id = 'courier-avatars');
  END IF;
END $$;

-- 12. Admin notification contacts & pending courier approval default
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS admin_notification_email text NOT NULL DEFAULT 'primehaven26@gmail.com',
  ADD COLUMN IF NOT EXISTS admin_notification_phone text NOT NULL DEFAULT '';

ALTER TABLE public.couriers
  ALTER COLUMN status SET DEFAULT 'pending';

-- 13. Wipe seeded/demo vendors, menu items, and preview demo orders cleanly
DELETE FROM public.menu_items WHERE vendor_id IN ('efua', 'waakye', 'mama', 'grill');
DELETE FROM public.preview_orders WHERE vendor_id IN ('efua', 'waakye', 'mama', 'grill');
DELETE FROM public.vendors WHERE is_demo = true OR id IN ('efua', 'waakye', 'mama', 'grill');

-- 14. Manual courier identity review, Refundable Courier Credit, and Probation Cap
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS courier_required_bond_pesewas integer NOT NULL DEFAULT 1500 CHECK (courier_required_bond_pesewas >= 0),
  ADD COLUMN IF NOT EXISTS courier_probation_drops_limit integer NOT NULL DEFAULT 3 CHECK (courier_probation_drops_limit >= 1),
  ADD COLUMN IF NOT EXISTS courier_probation_max_orders_per_run integer NOT NULL DEFAULT 2 CHECK (courier_probation_max_orders_per_run >= 1),
  ADD COLUMN IF NOT EXISTS courier_probation_cod_cap_pesewas integer NOT NULL DEFAULT 15000 CHECK (courier_probation_cod_cap_pesewas >= 0);

ALTER TABLE public.couriers
  ADD COLUMN IF NOT EXISTS liveness_status text NOT NULL DEFAULT 'not_submitted' CHECK (liveness_status IN ('not_submitted', 'submitted', 'verified', 'rejected')),
  ADD COLUMN IF NOT EXISTS security_bond_pesewas integer NOT NULL DEFAULT 0 CHECK (security_bond_pesewas >= 0),
  ADD COLUMN IF NOT EXISTS security_bond_status text NOT NULL DEFAULT 'unpaid' CHECK (security_bond_status IN ('unpaid', 'pending_review', 'posted', 'slashed', 'refunded')),
  ADD COLUMN IF NOT EXISTS security_bond_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS probation_completed_drops integer NOT NULL DEFAULT 0 CHECK (probation_completed_drops >= 0),
  ADD COLUMN IF NOT EXISTS probation_limit_drops integer NOT NULL DEFAULT 3 CHECK (probation_limit_drops >= 1),
  ADD COLUMN IF NOT EXISTS probation_graduated boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.courier_bond_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES public.couriers(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('deposit_submitted', 'bond_confirmed', 'bond_slashed', 'bond_refunded')),
  amount_pesewas integer NOT NULL,
  balance_after_pesewas integer NOT NULL CHECK (balance_after_pesewas >= 0),
  reference text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.courier_bond_ledger ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.courier_bond_ledger TO service_role;
GRANT SELECT ON public.courier_bond_ledger TO authenticated;

