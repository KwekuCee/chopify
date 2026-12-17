-- ChopGate Incremental Supabase Upgrade (v2)
-- Run this idempotent script in Supabase Dashboard -> SQL Editor if you already
-- applied the earlier schema and want to bring your project up to date with:
--   1. Standard 12:00 PM - 1:00 PM break delivery fee = GH¢5.00 (500 pesewas)
--   2. Outside-break pooled delivery pricing (1-3: GH¢8, 4-6: GH¢7, 7+: GH¢6)
--   3. Courier profile portrait photo URLs on couriers & orders
--   4. Low-data WebP Storage buckets (menu-images & courier-avatars)

BEGIN;

-- 1. Delivery fee default updates (GH¢5.00 = 500 pesewas)
ALTER TABLE public.platform_settings
  ALTER COLUMN delivery_fee_pesewas SET DEFAULT 500;

UPDATE public.platform_settings
SET delivery_fee_pesewas = 500,
    updated_at = now()
WHERE id = 1
  AND delivery_fee_pesewas = 400;

DO $$
BEGIN
  IF to_regclass('public.admin_settings') IS NOT NULL THEN
    ALTER TABLE public.admin_settings
      ALTER COLUMN delivery_fee_pesewas SET DEFAULT 500;
    UPDATE public.admin_settings
    SET delivery_fee_pesewas = 500,
        updated_at = now()
    WHERE id = 'default'
      AND delivery_fee_pesewas = 400;
  END IF;
END $$;

-- 2. Courier portrait photo URL
ALTER TABLE public.couriers
  ADD COLUMN IF NOT EXISTS profile_photo_url text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF to_regclass('public.riders') IS NOT NULL THEN
    ALTER TABLE public.riders
      ADD COLUMN IF NOT EXISTS profile_photo_url text NOT NULL DEFAULT '';
  END IF;
END $$;

-- 3. Order columns for outside-break pooled pricing and courier face photo
ALTER TABLE public.preview_orders
  ALTER COLUMN delivery_fee_pesewas SET DEFAULT 500;

ALTER TABLE public.preview_orders
  ADD COLUMN IF NOT EXISTS delivery_window text NOT NULL DEFAULT 'break' CHECK (delivery_window IN ('break', 'outside_break')),
  ADD COLUMN IF NOT EXISTS requested_delivery_time text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_courier_photo_url text;

DO $$
BEGIN
  IF to_regclass('public.orders') IS NOT NULL THEN
    ALTER TABLE public.orders
      ALTER COLUMN delivery_fee_pesewas SET DEFAULT 500;
    ALTER TABLE public.orders
      ADD COLUMN IF NOT EXISTS delivery_window text NOT NULL DEFAULT 'break' CHECK (delivery_window IN ('break', 'outside_break')),
      ADD COLUMN IF NOT EXISTS requested_delivery_time text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS assigned_courier_photo_url text;
  END IF;
END $$;

-- 4. Outside-break delivery fee calculation helper & updated connected order RPC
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

-- 5. WebP-enabled Supabase Storage buckets for dish photos and courier profile portraits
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

COMMIT;
