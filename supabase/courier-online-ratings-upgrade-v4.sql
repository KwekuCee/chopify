-- ============================================================================
-- Chopify Upgrade v4: Courier Online Status, Bond Service Charge Deduction,
-- and Per-Delivery Courier Ratings (Idempotent Supabase SQL Migration)
--
-- Covers:
--   1. public.couriers: is_online, last_online_at, rating_average, rating_count
--   2. public.courier_bond_ledger: allow 'service_charge_deducted' entry kind
--   3. public.chopgate_settle_courier_delivery_charge: deduct GH¢1.50 service
--      charge from security_bond_pesewas (and log in courier_bond_ledger)
--      instead of credit_balance_pesewas / courier_credit_ledger
--   4. public.courier_ratings: one rating per delivered order (allows a
--      customer to rate the same courier across multiple distinct deliveries),
--      RLS policies, indexes, and automatic aggregate refresh trigger
--
-- Safe to run repeatedly in the Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Courier online availability & aggregated rating columns
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.couriers') IS NOT NULL THEN
    ALTER TABLE public.couriers
      ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS last_online_at timestamptz,
      ADD COLUMN IF NOT EXISTS rating_average numeric(3, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS rating_count integer NOT NULL DEFAULT 0;

    CREATE INDEX IF NOT EXISTS idx_couriers_online_status
      ON public.couriers (status, is_online);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Allow 'service_charge_deducted' in public.courier_bond_ledger
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.courier_bond_ledger') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.courier_bond_ledger'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%kind%'
    LOOP
      EXECUTE format('ALTER TABLE public.courier_bond_ledger DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.courier_bond_ledger
      ADD CONSTRAINT courier_bond_ledger_kind_check
      CHECK (
        kind IN (
          'deposit_submitted',
          'bond_confirmed',
          'bond_slashed',
          'bond_refunded',
          'service_charge_deducted'
        )
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Update delivery settlement RPC to deduct service charge from Security Bond
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chopgate_settle_courier_delivery_charge(
  p_order_id text,
  p_expected_updated_at timestamptz,
  p_order_data jsonb,
  p_courier_account_id uuid,
  p_charge_pesewas integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  stored_order public.chopgate_live_orders;
  courier public.couriers;
  deducted integer;
  next_bond_balance integer;
  next_bond_status text;
  new_updated_at timestamptz;
  order_ref text;
  already_charged boolean := false;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_charge_pesewas <= 0 OR p_order_data->>'status' <> 'delivered' THEN
    RAISE EXCEPTION 'Invalid delivery settlement';
  END IF;

  SELECT * INTO stored_order FROM public.chopgate_live_orders
  WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Live order not found'; END IF;

  IF stored_order.status = 'delivered' THEN
    SELECT security_bond_pesewas, security_bond_status
    INTO next_bond_balance, next_bond_status
    FROM public.couriers
    WHERE account_id = p_courier_account_id;
    RETURN jsonb_build_object(
      'alreadyDelivered', true,
      'bondBalancePesewas', coalesce(next_bond_balance, 0),
      'bondStatus', coalesce(next_bond_status, 'unpaid'),
      'balancePesewas', coalesce(next_bond_balance, 0)
    );
  END IF;

  IF stored_order.updated_at <> p_expected_updated_at THEN
    RAISE EXCEPTION 'This order was updated elsewhere. Refresh the page and try again.';
  END IF;

  SELECT * INTO courier FROM public.couriers
  WHERE account_id = p_courier_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Courier record is not registered'; END IF;

  order_ref := 'delivery:' || coalesce(nullif(p_order_data->>'orderNumber', ''), p_order_id);
  new_updated_at := (p_order_data->>'updatedAt')::timestamptz;

  SELECT EXISTS (
    SELECT 1
    FROM public.courier_bond_ledger
    WHERE courier_id = courier.id
      AND kind = 'service_charge_deducted'
      AND (reference = order_ref OR reference = 'delivery:' || p_order_id)
  ) INTO already_charged;

  IF already_charged THEN
    next_bond_balance := coalesce(courier.security_bond_pesewas, 0);
    next_bond_status := coalesce(courier.security_bond_status, 'posted');
  ELSE
    IF coalesce(courier.security_bond_pesewas, 0) < p_charge_pesewas THEN
      RAISE EXCEPTION 'Insufficient Security Bond balance. Top up your Security Bond before completing this delivery.';
    END IF;
    deducted := LEAST(coalesce(courier.security_bond_pesewas, 0), p_charge_pesewas);
    next_bond_balance := GREATEST(0, coalesce(courier.security_bond_pesewas, 0) - deducted);
    next_bond_status := CASE
      WHEN next_bond_balance < p_charge_pesewas THEN 'unpaid'
      ELSE coalesce(courier.security_bond_status, 'posted')
    END;

    UPDATE public.couriers
    SET security_bond_pesewas = next_bond_balance,
        credit_balance_pesewas = GREATEST(0, COALESCE(credit_balance_pesewas, next_bond_balance + deducted) - deducted),
        security_bond_status = next_bond_status,
        updated_at = now()
    WHERE id = courier.id;

    INSERT INTO public.courier_bond_ledger (
      courier_id, kind, amount_pesewas, balance_after_pesewas, reference, note
    )
    VALUES (
      courier.id,
      'service_charge_deducted',
      -deducted,
      next_bond_balance,
      order_ref,
      format('GH¢%s service charge deducted from Security Bond for completed delivery', to_char(p_charge_pesewas / 100.0, 'FM999990.00'))
    );
  END IF;

  UPDATE public.chopgate_live_orders
  SET status = 'delivered',
      order_data = p_order_data,
      updated_at = new_updated_at
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'alreadyDelivered', false,
    'bondBalancePesewas', next_bond_balance,
    'bondStatus', next_bond_status,
    'balancePesewas', next_bond_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_settle_courier_delivery_charge(text, timestamptz, jsonb, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_settle_courier_delivery_charge(text, timestamptz, jsonb, uuid, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Per-delivery courier ratings table (one rating per order_id)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courier_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL UNIQUE,
  order_number text NOT NULL DEFAULT '',
  courier_id text NOT NULL,
  customer_account_id text,
  customer_name text NOT NULL DEFAULT '',
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_courier_ratings_courier_id
  ON public.courier_ratings (courier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_courier_ratings_customer_account
  ON public.courier_ratings (customer_account_id, created_at DESC);

ALTER TABLE public.courier_ratings ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.courier_ratings TO service_role;
GRANT SELECT, INSERT ON public.courier_ratings TO authenticated;

DROP POLICY IF EXISTS "courier_ratings_select_public_authenticated" ON public.courier_ratings;
CREATE POLICY "courier_ratings_select_public_authenticated"
  ON public.courier_ratings
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "courier_ratings_insert_own" ON public.courier_ratings;
CREATE POLICY "courier_ratings_insert_own"
  ON public.courier_ratings
  FOR INSERT TO authenticated
  WITH CHECK (
    customer_account_id IS NOT NULL
    AND customer_account_id = auth.uid()::text
  );

-- Keep public.couriers rating_average & rating_count synchronized
CREATE OR REPLACE FUNCTION public.refresh_courier_rating_stats(p_courier_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_avg numeric(3, 2) := 0;
  v_cnt integer := 0;
BEGIN
  IF p_courier_id IS NULL OR p_courier_id = '' OR to_regclass('public.couriers') IS NULL THEN
    RETURN;
  END IF;

  SELECT
    coalesce(round(avg(rating)::numeric, 2), 0),
    count(*)::integer
  INTO v_avg, v_cnt
  FROM public.courier_ratings
  WHERE courier_id = p_courier_id;

  UPDATE public.couriers
  SET rating_average = v_avg,
      rating_count = v_cnt,
      updated_at = now()
  WHERE account_id::text = p_courier_id
     OR id::text = p_courier_id;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_courier_rating_stats(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_courier_rating_stats(text) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_courier_ratings_refresh()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_courier_rating_stats(OLD.courier_id);
    RETURN OLD;
  END IF;
  PERFORM public.refresh_courier_rating_stats(NEW.courier_id);
  IF TG_OP = 'UPDATE' AND OLD.courier_id IS DISTINCT FROM NEW.courier_id THEN
    PERFORM public.refresh_courier_rating_stats(OLD.courier_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS courier_ratings_after_change ON public.courier_ratings;
CREATE TRIGGER courier_ratings_after_change
  AFTER INSERT OR UPDATE OR DELETE ON public.courier_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_courier_ratings_refresh();

-- Optional convenience columns on public.preview_orders if present
DO $$
BEGIN
  IF to_regclass('public.preview_orders') IS NOT NULL THEN
    ALTER TABLE public.preview_orders
      ADD COLUMN IF NOT EXISTS courier_rating smallint CHECK (courier_rating IS NULL OR courier_rating BETWEEN 1 AND 5),
      ADD COLUMN IF NOT EXISTS courier_rating_comment text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS courier_rated_at timestamptz;
  END IF;
END $$;
