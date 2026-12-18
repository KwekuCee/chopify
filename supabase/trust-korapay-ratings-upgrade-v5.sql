-- ============================================================================
-- Chopify Upgrade v5: Proof of Delivery (PIN or Photo), KoraPay Customer Food
-- Checkout, and Real Kitchen & Dish Ratings (Idempotent Supabase SQL Migration)
--
-- Covers:
--   1. public.korapay_payment_intents: add 'customer_order' purpose + order_id
--   2. public.chopgate_create_korapay_payment_intent: support 'customer_order'
--      with server-side order ownership & exact food_total_pesewas validation
--   3. public.chopgate_process_korapay_webhook: atomically settle paid
--      'customer_order' intents on public.chopgate_live_orders (marking
--      momoConfirmed = true and status = 'placed' when awaiting_payment)
--   4. public.vendor_ratings & public.dish_ratings: one rating per delivered
--      order (and per ordered dish), RLS policies, indexes, and trigger to keep
--      public.vendors.rating and review_count synchronized
--   5. Optional columns on public.preview_orders for proof/payment/ratings
--   6. Dual vendor payout modes ('instant_momo' vs 'korapay_next_day') and
--      MoMo payout network on public.vendors
--   7. public.vendor_wallet_entries & public.vendor_payouts (service_role RLS)
--      so KoraPay deducts the vendor's commission (e.g. 8% or 10%) at source,
--      credits the full net share (92% or 90%) for next-day settlement (UTC+0),
--      and records gateway/transfer fees strictly against the platform's share
--   8. Atomic service_role RPCs: chopgate_request_vendor_payout,
--      chopgate_resolve_vendor_payout, chopgate_process_korapay_transfer_webhook
--
-- Safe to run repeatedly in the Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Extend public.korapay_payment_intents for customer food orders
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.korapay_payment_intents') IS NOT NULL THEN
    ALTER TABLE public.korapay_payment_intents
      ADD COLUMN IF NOT EXISTS order_id text;

    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.korapay_payment_intents'::regclass
        AND contype = 'c'
        AND (
          pg_get_constraintdef(oid) ILIKE '%purpose%'
          OR pg_get_constraintdef(oid) ILIKE '%vendor_commission%'
        )
    LOOP
      EXECUTE format(
        'ALTER TABLE public.korapay_payment_intents DROP CONSTRAINT IF EXISTS %I',
        v_con.conname
      );
    END LOOP;

    ALTER TABLE public.korapay_payment_intents
      ADD CONSTRAINT korapay_payment_intents_purpose_check
      CHECK (
        purpose IN ('vendor_commission', 'courier_bond', 'courier_credit_topup', 'customer_order')
      );

    ALTER TABLE public.korapay_payment_intents
      ADD CONSTRAINT korapay_payment_intents_scope_check
      CHECK (
        (purpose = 'vendor_commission' AND vendor_id IS NOT NULL AND period_start IS NOT NULL AND order_id IS NULL)
        OR (purpose = 'customer_order' AND order_id IS NOT NULL AND period_start IS NULL)
        OR (purpose IN ('courier_bond', 'courier_credit_topup') AND vendor_id IS NULL AND period_start IS NULL AND order_id IS NULL)
      );

    CREATE INDEX IF NOT EXISTS korapay_payment_intents_order_id_idx
      ON public.korapay_payment_intents (order_id)
      WHERE order_id IS NOT NULL;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Update chopgate_create_korapay_payment_intent to support customer_order
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.chopgate_create_korapay_payment_intent(text, uuid, text, integer, text, date);

CREATE OR REPLACE FUNCTION public.chopgate_create_korapay_payment_intent(
  p_reference text,
  p_account_id uuid,
  p_purpose text,
  p_amount_pesewas integer,
  p_vendor_id text DEFAULT NULL,
  p_period_start date DEFAULT NULL,
  p_order_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  courier public.couriers;
  statement public.vendor_commission_statements;
  live_order public.chopgate_live_orders;
  required_bond integer;
  pending_credit integer;
  stored_food_pesewas integer;
  stored_momo_confirmed boolean;
  result public.korapay_payment_intents;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF length(coalesce(p_reference, '')) < 8 OR p_amount_pesewas <= 0 THEN
    RAISE EXCEPTION 'Invalid payment amount or reference';
  END IF;
  IF p_purpose NOT IN ('vendor_commission', 'courier_bond', 'courier_credit_topup', 'customer_order') THEN
    RAISE EXCEPTION 'Unsupported payment purpose';
  END IF;

  UPDATE public.korapay_payment_intents
  SET status = 'failed', completed_at = now(), updated_at = now()
  WHERE account_id = p_account_id
    AND status = 'pending'
    AND checkout_url = ''
    AND created_at < now() - interval '10 minutes';

  IF p_purpose = 'customer_order' THEN
    IF p_order_id IS NULL OR p_order_id = '' THEN
      RAISE EXCEPTION 'Order reference is required for customer checkout';
    END IF;
    SELECT * INTO live_order
    FROM public.chopgate_live_orders
    WHERE id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found for payment';
    END IF;
    IF live_order.customer_account_id::text IS DISTINCT FROM p_account_id::text THEN
      RAISE EXCEPTION 'You can only pay for your own order';
    END IF;
    IF live_order.status IN ('cancelled', 'delivered', 'locked') THEN
      RAISE EXCEPTION 'This order can no longer be paid online';
    END IF;
    stored_food_pesewas := coalesce((live_order.order_data->>'foodTotalPesewas')::integer, 0);
    stored_momo_confirmed := coalesce((live_order.order_data->>'momoConfirmed')::boolean, false);
    IF stored_momo_confirmed THEN
      RAISE EXCEPTION 'Food payment for this order is already confirmed';
    END IF;
    IF stored_food_pesewas <= 0 OR stored_food_pesewas <> p_amount_pesewas THEN
      RAISE EXCEPTION 'Payment amount does not match the server-calculated food total';
    END IF;
  ELSIF p_purpose = 'vendor_commission' THEN
    SELECT * INTO statement
    FROM public.vendor_commission_statements
    WHERE vendor_id = p_vendor_id AND period_start = p_period_start
    FOR UPDATE;
    IF NOT FOUND OR statement.status NOT IN ('issued', 'grace', 'overdue')
       OR statement.amount_due_pesewas <> p_amount_pesewas
       OR statement.amount_due_pesewas <= 0 THEN
      RAISE EXCEPTION 'Weekly statement is not payable or amount does not match';
    END IF;
    IF statement.payment_reference IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.korapay_payment_intents
      WHERE reference = statement.payment_reference AND status = 'pending'
    ) THEN
      RAISE EXCEPTION 'A payment is already pending for this statement';
    END IF;
    IF p_account_id::text <> p_vendor_id THEN
      RAISE EXCEPTION 'Vendor account mismatch';
    END IF;
  ELSE
    SELECT * INTO courier FROM public.couriers
    WHERE account_id = p_account_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Courier account is not registered';
    END IF;
    IF p_purpose = 'courier_credit_topup' THEN
      SELECT coalesce(sum(amount_pesewas), 0)::integer INTO pending_credit
      FROM public.korapay_payment_intents
      WHERE account_id = p_account_id
        AND purpose = 'courier_credit_topup'
        AND status = 'pending';
      IF p_amount_pesewas < 1000 OR
         courier.credit_balance_pesewas + pending_credit + p_amount_pesewas > 30000 THEN
        RAISE EXCEPTION 'Top-up must be at least GH¢10.00 and keep credit under GH¢300.00';
      END IF;
    ELSE
      SELECT coalesce(max(courier_required_bond_pesewas), 1500) INTO required_bond
      FROM public.platform_settings WHERE id = 1;
      IF p_amount_pesewas < greatest(0, required_bond - courier.security_bond_pesewas) THEN
        RAISE EXCEPTION 'Bond payment is below the outstanding required amount';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.korapay_payment_intents (
    reference, account_id, purpose, vendor_id, period_start, order_id, amount_pesewas
  )
  VALUES (
    p_reference, p_account_id, p_purpose,
    CASE WHEN p_purpose = 'vendor_commission' THEN p_vendor_id WHEN p_purpose = 'customer_order' THEN live_order.vendor_id ELSE NULL END,
    CASE WHEN p_purpose = 'vendor_commission' THEN p_period_start ELSE NULL END,
    CASE WHEN p_purpose = 'customer_order' THEN p_order_id ELSE NULL END,
    p_amount_pesewas
  )
  RETURNING * INTO result;

  IF p_purpose = 'vendor_commission' THEN
    UPDATE public.vendor_commission_statements
    SET payment_reference = p_reference, updated_at = now()
    WHERE id = statement.id;
  END IF;

  RETURN to_jsonb(result);
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_create_korapay_payment_intent(text, uuid, text, integer, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_create_korapay_payment_intent(text, uuid, text, integer, text, date, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 2b. Vendor payout mode columns, settlement wallet ledger & vendor payouts
--     (created before webhook RPC so customer_order settlement can credit them)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.vendors') IS NOT NULL THEN
    ALTER TABLE public.vendors
      ADD COLUMN IF NOT EXISTS payout_mode text NOT NULL DEFAULT 'korapay_next_day'
        CHECK (payout_mode IN ('instant_momo', 'korapay_next_day')),
      ADD COLUMN IF NOT EXISTS momo_number text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS momo_account_name text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS momo_network text NOT NULL DEFAULT ''
        CHECK (momo_network IN ('', 'mtn', 'telecel', 'airteltigo'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.vendor_wallet_entries (
  id text PRIMARY KEY,
  vendor_id text NOT NULL,
  order_id text,
  order_number text NOT NULL DEFAULT '',
  payout_id text,
  entry_type text NOT NULL CHECK (entry_type IN ('order_credit', 'payout_debit', 'payout_refund')),
  gross_food_pesewas integer NOT NULL DEFAULT 0 CHECK (gross_food_pesewas >= 0),
  commission_bps integer NOT NULL DEFAULT 0 CHECK (commission_bps BETWEEN 0 AND 10000),
  commission_pesewas integer NOT NULL DEFAULT 0 CHECK (commission_pesewas >= 0),
  net_amount_pesewas integer NOT NULL,
  platform_fee_pesewas integer NOT NULL DEFAULT 0 CHECK (platform_fee_pesewas >= 0),
  settles_at timestamptz NOT NULL DEFAULT now(),
  reference text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_wallet_entries_order_unique
  ON public.vendor_wallet_entries (vendor_id, order_id, entry_type)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vendor_wallet_entries_vendor_settles
  ON public.vendor_wallet_entries (vendor_id, settles_at DESC, created_at DESC);

ALTER TABLE public.vendor_wallet_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_wallet_entries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vendor_wallet_entries TO service_role;

CREATE TABLE IF NOT EXISTS public.vendor_payouts (
  id text PRIMARY KEY,
  vendor_id text NOT NULL,
  reference text NOT NULL UNIQUE,
  provider_reference text NOT NULL DEFAULT '',
  amount_pesewas integer NOT NULL CHECK (amount_pesewas > 0),
  platform_transfer_fee_pesewas integer NOT NULL DEFAULT 0 CHECK (platform_transfer_fee_pesewas >= 0),
  fee_borne_by text NOT NULL DEFAULT 'platform' CHECK (fee_borne_by = 'platform'),
  destination_momo_number text NOT NULL,
  destination_momo_name text NOT NULL DEFAULT '',
  destination_network text NOT NULL DEFAULT ''
    CHECK (destination_network IN ('', 'mtn', 'telecel', 'airteltigo')),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'processing', 'paid', 'failed', 'cancelled')),
  failure_reason text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_payouts_vendor_requested
  ON public.vendor_payouts (vendor_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_vendor_payouts_status
  ON public.vendor_payouts (status, requested_at DESC);

ALTER TABLE public.vendor_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_payouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vendor_payouts TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Update chopgate_process_korapay_webhook to settle customer_order intents
--    and credit the vendor's next-day wallet minus platform commission
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chopgate_process_korapay_webhook(
  p_reference text,
  p_provider_reference text,
  p_event text,
  p_data_status text,
  p_amount_pesewas integer,
  p_currency text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  payment public.korapay_payment_intents;
  courier public.couriers;
  statement public.vendor_commission_statements;
  live_order public.chopgate_live_orders;
  required_bond integer;
  next_balance integer;
  next_status text;
  paid_at_iso text;
  settles_at_ts timestamptz;
  settles_at_iso text;
  v_commission_bps integer;
  v_commission_pesewas integer;
  v_vendor_net_pesewas integer;
  v_order_number text;
  v_vendor_rate integer;
  updated_order_data jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO payment
  FROM public.korapay_payment_intents
  WHERE reference = p_reference
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown KoraPay payment reference'; END IF;
  IF payment.status = 'succeeded' THEN
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'status', 'succeeded',
      'purpose', payment.purpose, 'orderId', payment.order_id, 'reference', payment.reference
    );
  END IF;
  IF payment.status = 'failed' THEN
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'status', 'failed',
      'purpose', payment.purpose, 'orderId', payment.order_id, 'reference', payment.reference
    );
  END IF;

  IF p_event = 'charge.failed' OR p_data_status = 'failed' THEN
    UPDATE public.korapay_payment_intents
    SET status = 'failed', provider_reference = p_provider_reference, updated_at = now(),
        completed_at = now()
    WHERE reference = p_reference;
    IF payment.purpose = 'vendor_commission' THEN
      UPDATE public.vendor_commission_statements
      SET payment_reference = NULL, updated_at = now()
      WHERE vendor_id = payment.vendor_id AND period_start = payment.period_start
        AND payment_reference = p_reference;
    END IF;
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', false, 'status', 'failed',
      'purpose', payment.purpose, 'orderId', payment.order_id, 'reference', payment.reference
    );
  END IF;

  IF p_event <> 'charge.success' OR p_data_status <> 'success' THEN
    RAISE EXCEPTION 'Unsupported KoraPay payment event';
  END IF;
  IF p_currency <> 'GHS' OR p_amount_pesewas <> payment.amount_pesewas THEN
    RAISE EXCEPTION 'KoraPay amount or currency does not match payment intent';
  END IF;

  IF payment.purpose = 'customer_order' THEN
    SELECT * INTO live_order
    FROM public.chopgate_live_orders
    WHERE id = payment.order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Live order not found for KoraPay settlement';
    END IF;
    IF coalesce((live_order.order_data->>'foodTotalPesewas')::integer, 0) <> payment.amount_pesewas THEN
      RAISE EXCEPTION 'Order food total does not match KoraPay payment intent';
    END IF;
    paid_at_iso := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    settles_at_ts := (date_trunc('day', now() AT TIME ZONE 'UTC') + interval '1 day') AT TIME ZONE 'UTC';
    settles_at_iso := to_char(settles_at_ts AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    v_vendor_rate := NULL;
    IF to_regclass('public.vendors') IS NOT NULL THEN
      SELECT commission_bps INTO v_vendor_rate
      FROM public.vendors
      WHERE id = live_order.vendor_id;
    END IF;
    v_commission_bps := greatest(
      0,
      least(
        10000,
        coalesce(
          nullif(live_order.order_data->>'commissionBpsSnapshot', '')::integer,
          v_vendor_rate,
          800
        )
      )
    );
    v_commission_pesewas := round((payment.amount_pesewas::numeric * v_commission_bps) / 10000.0)::integer;
    v_vendor_net_pesewas := greatest(0, payment.amount_pesewas - v_commission_pesewas);
    v_order_number := coalesce(live_order.order_data->>'orderNumber', live_order.id);
    next_status := CASE WHEN live_order.status = 'awaiting_payment' THEN 'placed' ELSE live_order.status END;
    updated_order_data := live_order.order_data || jsonb_build_object(
      'paymentProvider', 'korapay',
      'momoConfirmed', true,
      'vendorCashSettled', true,
      'korapayReference', coalesce(nullif(p_provider_reference, ''), p_reference),
      'korapayPaidAt', paid_at_iso,
      'commissionBpsSnapshot', v_commission_bps,
      'commissionPesewas', v_commission_pesewas,
      'vendorNetPesewas', v_vendor_net_pesewas,
      'commissionDeductedAtSource', true,
      'settlesAt', settles_at_iso,
      'status', next_status,
      'updatedAt', paid_at_iso
    );
    UPDATE public.chopgate_live_orders
    SET status = next_status,
        order_data = updated_order_data,
        updated_at = now()
    WHERE id = live_order.id;

    INSERT INTO public.vendor_wallet_entries (
      id, vendor_id, order_id, order_number, entry_type,
      gross_food_pesewas, commission_bps, commission_pesewas, net_amount_pesewas,
      platform_fee_pesewas, settles_at, reference, note
    )
    VALUES (
      'vw-' || replace(gen_random_uuid()::text, '-', ''),
      live_order.vendor_id,
      live_order.id,
      v_order_number,
      'order_credit',
      payment.amount_pesewas,
      v_commission_bps,
      v_commission_pesewas,
      v_vendor_net_pesewas,
      0,
      settles_at_ts,
      coalesce(nullif(p_provider_reference, ''), p_reference),
      format(
        'KoraPay food order %s settled (%s%% commission retained by Chopify; fees borne by platform)',
        v_order_number,
        to_char(v_commission_bps / 100.0, 'FM990.00')
      )
    )
    ON CONFLICT (vendor_id, order_id, entry_type) WHERE order_id IS NOT NULL DO NOTHING;
  ELSIF payment.purpose IN ('courier_credit_topup', 'courier_bond') THEN
    SELECT * INTO courier FROM public.couriers
    WHERE account_id = payment.account_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Courier account is not registered'; END IF;
    IF payment.purpose = 'courier_credit_topup' THEN
      next_balance := courier.credit_balance_pesewas + payment.amount_pesewas;
      IF next_balance > 30000 THEN RAISE EXCEPTION 'Courier credit cap exceeded'; END IF;
      UPDATE public.couriers
      SET credit_balance_pesewas = next_balance, updated_at = now()
      WHERE id = courier.id;
      INSERT INTO public.courier_credit_ledger (
        courier_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason
      )
      VALUES (
        courier.id, 'topup', payment.amount_pesewas, next_balance, p_reference,
        'KoraPay-verified Courier Credit top-up'
      );
    ELSE
      SELECT coalesce(max(courier_required_bond_pesewas), 1500) INTO required_bond
      FROM public.platform_settings WHERE id = 1;
      next_balance := courier.security_bond_pesewas + payment.amount_pesewas;
      UPDATE public.couriers
      SET security_bond_pesewas = next_balance,
          security_bond_status = CASE
            WHEN next_balance >= required_bond THEN 'posted'
            ELSE 'pending_review'
          END,
          security_bond_reference = p_reference,
          updated_at = now()
      WHERE id = courier.id;
      INSERT INTO public.courier_bond_ledger (
        courier_id, kind, amount_pesewas, balance_after_pesewas, reference, note
      )
      VALUES (
        courier.id, 'bond_confirmed', payment.amount_pesewas, next_balance, p_reference,
        'KoraPay-verified refundable courier bond deposit'
      );
    END IF;
  ELSE
    SELECT * INTO statement
    FROM public.vendor_commission_statements
    WHERE vendor_id = payment.vendor_id AND period_start = payment.period_start
    FOR UPDATE;
    IF NOT FOUND OR statement.payment_reference <> p_reference
       OR statement.amount_due_pesewas <> payment.amount_pesewas THEN
      RAISE EXCEPTION 'Vendor statement does not match payment intent';
    END IF;
    UPDATE public.vendor_commission_statements
    SET status = 'paid', paid_at = now(), updated_at = now()
    WHERE id = statement.id;
    IF EXISTS (
      SELECT 1 FROM public.vendor_commission_statements
      WHERE vendor_id = payment.vendor_id AND status = 'overdue' AND amount_due_pesewas > 0
    ) THEN
      UPDATE public.vendor_settlements
      SET status = CASE WHEN pause_reason = 'admin' THEN status ELSE 'paused' END,
          note = CASE
            WHEN pause_reason = 'admin' THEN note
            ELSE 'Another weekly commission statement is overdue.'
          END,
          pause_reason = CASE WHEN pause_reason = 'admin' THEN 'admin' ELSE 'unpaid_commission' END,
          updated_at = now()
      WHERE vendor_id = payment.vendor_id;
    ELSE
      UPDATE public.vendor_settlements
      SET status = CASE WHEN pause_reason = 'admin' THEN status ELSE 'paid' END,
          note = CASE
            WHEN pause_reason = 'admin' THEN note
            ELSE 'Weekly commission paid through KoraPay.'
          END,
          pause_reason = CASE WHEN pause_reason = 'unpaid_commission' THEN 'none' ELSE pause_reason END,
          updated_at = now()
      WHERE vendor_id = payment.vendor_id;
      UPDATE public.vendors
      SET billing_status = CASE
            WHEN billing_pause_reason = 'unpaid_commission' THEN 'active'
            ELSE billing_status
          END,
          billing_pause_reason = CASE
            WHEN billing_pause_reason = 'unpaid_commission' THEN 'none'
            ELSE billing_pause_reason
          END
      WHERE id = payment.vendor_id;
    END IF;
  END IF;

  UPDATE public.korapay_payment_intents
  SET status = 'succeeded', provider_reference = p_provider_reference,
      updated_at = now(), completed_at = now()
  WHERE reference = p_reference;

  RETURN jsonb_build_object(
    'ok', true, 'duplicate', false, 'status', 'succeeded',
    'purpose', payment.purpose, 'orderId', payment.order_id, 'reference', payment.reference
  );
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_process_korapay_webhook(text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_process_korapay_webhook(text, text, text, text, integer, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Real kitchen & dish ratings tables (one rating per delivered order)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vendor_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL UNIQUE,
  order_number text NOT NULL DEFAULT '',
  vendor_id text NOT NULL,
  customer_account_id text,
  customer_name text NOT NULL DEFAULT '',
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_ratings_vendor_id
  ON public.vendor_ratings (vendor_id, created_at DESC);

ALTER TABLE public.vendor_ratings ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.vendor_ratings TO service_role;
GRANT SELECT ON public.vendor_ratings TO anon, authenticated;

DROP POLICY IF EXISTS "vendor_ratings_select_public" ON public.vendor_ratings;
CREATE POLICY "vendor_ratings_select_public"
  ON public.vendor_ratings
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE TABLE IF NOT EXISTS public.dish_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL,
  vendor_id text NOT NULL,
  menu_item_id text NOT NULL,
  menu_item_name text NOT NULL DEFAULT '',
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, menu_item_id)
);

CREATE INDEX IF NOT EXISTS idx_dish_ratings_menu_item_id
  ON public.dish_ratings (menu_item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dish_ratings_vendor_id
  ON public.dish_ratings (vendor_id, created_at DESC);

ALTER TABLE public.dish_ratings ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.dish_ratings TO service_role;
GRANT SELECT ON public.dish_ratings TO anon, authenticated;

DROP POLICY IF EXISTS "dish_ratings_select_public" ON public.dish_ratings;
CREATE POLICY "dish_ratings_select_public"
  ON public.dish_ratings
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.refresh_vendor_rating_stats(p_vendor_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_avg numeric(3, 2) := 0;
  v_cnt integer := 0;
BEGIN
  IF p_vendor_id IS NULL OR p_vendor_id = '' OR to_regclass('public.vendors') IS NULL THEN
    RETURN;
  END IF;

  SELECT
    coalesce(round(avg(rating)::numeric, 1), 0),
    count(*)::integer
  INTO v_avg, v_cnt
  FROM public.vendor_ratings
  WHERE vendor_id = p_vendor_id;

  IF v_cnt > 0 THEN
    UPDATE public.vendors
    SET rating = v_avg,
        review_count = v_cnt
    WHERE id = p_vendor_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_vendor_rating_stats(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_vendor_rating_stats(text) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_vendor_ratings_refresh()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_vendor_rating_stats(OLD.vendor_id);
    RETURN OLD;
  END IF;
  PERFORM public.refresh_vendor_rating_stats(NEW.vendor_id);
  IF TG_OP = 'UPDATE' AND OLD.vendor_id IS DISTINCT FROM NEW.vendor_id THEN
    PERFORM public.refresh_vendor_rating_stats(OLD.vendor_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vendor_ratings_after_change ON public.vendor_ratings;
CREATE TRIGGER vendor_ratings_after_change
  AFTER INSERT OR UPDATE OR DELETE ON public.vendor_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_vendor_ratings_refresh();

-- ----------------------------------------------------------------------------
-- 5. Optional convenience columns on public.preview_orders if present
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.preview_orders') IS NOT NULL THEN
    ALTER TABLE public.preview_orders
      ADD COLUMN IF NOT EXISTS payment_provider text NOT NULL DEFAULT 'manual_momo',
      ADD COLUMN IF NOT EXISTS korapay_reference text,
      ADD COLUMN IF NOT EXISTS korapay_paid_at timestamptz,
      ADD COLUMN IF NOT EXISTS delivery_proof_method text
        CHECK (delivery_proof_method IS NULL OR delivery_proof_method IN ('pin', 'photo')),
      ADD COLUMN IF NOT EXISTS delivery_proof_photo_url text,
      ADD COLUMN IF NOT EXISTS delivery_proof_note text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS vendor_rating smallint
        CHECK (vendor_rating IS NULL OR vendor_rating BETWEEN 1 AND 5),
      ADD COLUMN IF NOT EXISTS vendor_rating_comment text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS vendor_rated_at timestamptz;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Atomic vendor payout request, resolution & KoraPay transfer webhook RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chopgate_request_vendor_payout(
  p_payout_id text,
  p_vendor_id text,
  p_reference text,
  p_amount_pesewas integer,
  p_momo_number text,
  p_momo_name text,
  p_network text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_available integer := 0;
  v_payout public.vendor_payouts;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF coalesce(p_vendor_id, '') = '' OR coalesce(p_reference, '') = '' OR coalesce(p_momo_number, '') = '' THEN
    RAISE EXCEPTION 'Vendor ID, reference, and MoMo number are required';
  END IF;
  IF p_amount_pesewas < 100 THEN
    RAISE EXCEPTION 'Minimum withdrawal amount is GH¢1.00';
  END IF;
  IF coalesce(p_network, '') NOT IN ('', 'mtn', 'telecel', 'airteltigo') THEN
    RAISE EXCEPTION 'Unsupported MoMo network';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('vendor_payout:' || p_vendor_id));

  SELECT coalesce(sum(net_amount_pesewas), 0)::integer INTO v_available
  FROM public.vendor_wallet_entries
  WHERE vendor_id = p_vendor_id
    AND (entry_type <> 'order_credit' OR settles_at <= now());

  IF p_amount_pesewas > v_available THEN
    RAISE EXCEPTION 'Requested withdrawal exceeds settled available balance (GH¢%). Today''s KoraPay payments settle tomorrow.',
      to_char(greatest(0, v_available) / 100.0, 'FM999999990.00');
  END IF;

  INSERT INTO public.vendor_payouts (
    id, vendor_id, reference, provider_reference,
    amount_pesewas, platform_transfer_fee_pesewas, fee_borne_by,
    destination_momo_number, destination_momo_name, destination_network,
    status, failure_reason
  )
  VALUES (
    p_payout_id, p_vendor_id, p_reference, '',
    p_amount_pesewas, 0, 'platform',
    p_momo_number, coalesce(p_momo_name, ''), coalesce(p_network, ''),
    'requested', ''
  )
  RETURNING * INTO v_payout;

  INSERT INTO public.vendor_wallet_entries (
    id, vendor_id, order_id, order_number, payout_id, entry_type,
    gross_food_pesewas, commission_bps, commission_pesewas, net_amount_pesewas,
    platform_fee_pesewas, settles_at, reference, note
  )
  VALUES (
    'vw-' || replace(gen_random_uuid()::text, '-', ''),
    p_vendor_id,
    NULL,
    '',
    p_payout_id,
    'payout_debit',
    0, 0, 0,
    -p_amount_pesewas,
    0,
    now(),
    p_reference,
    format('Withdrawal requested to %s (transfer fees borne by Chopify)', p_momo_number)
  );

  RETURN to_jsonb(v_payout);
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_request_vendor_payout(text, text, text, integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_request_vendor_payout(text, text, text, integer, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.chopgate_resolve_vendor_payout(
  p_payout_id text,
  p_next_status text,
  p_provider_reference text DEFAULT '',
  p_transfer_fee_pesewas integer DEFAULT 0,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payout public.vendor_payouts;
  v_fee integer := greatest(0, coalesce(p_transfer_fee_pesewas, 0));
  v_updated public.vendor_payouts;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_next_status NOT IN ('processing', 'paid', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid payout status transition';
  END IF;

  SELECT * INTO v_payout
  FROM public.vendor_payouts
  WHERE id = p_payout_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vendor payout request not found';
  END IF;

  IF v_payout.status IN ('paid', 'failed', 'cancelled') THEN
    RETURN jsonb_build_object('duplicate', true, 'payout', to_jsonb(v_payout));
  END IF;

  UPDATE public.vendor_payouts
  SET status = p_next_status,
      provider_reference = CASE
        WHEN nullif(p_provider_reference, '') IS NOT NULL THEN p_provider_reference
        ELSE provider_reference
      END,
      platform_transfer_fee_pesewas = CASE
        WHEN p_next_status = 'paid' THEN v_fee
        ELSE platform_transfer_fee_pesewas
      END,
      failure_reason = CASE
        WHEN p_next_status IN ('failed', 'cancelled') THEN coalesce(p_reason, '')
        ELSE failure_reason
      END,
      processed_at = CASE
        WHEN p_next_status IN ('paid', 'failed', 'cancelled') THEN now()
        ELSE processed_at
      END,
      updated_at = now()
  WHERE id = v_payout.id
  RETURNING * INTO v_updated;

  IF p_next_status = 'paid' AND v_fee > 0 THEN
    UPDATE public.vendor_wallet_entries
    SET platform_fee_pesewas = v_fee
    WHERE payout_id = v_payout.id AND entry_type = 'payout_debit';
  END IF;

  IF p_next_status IN ('failed', 'cancelled') THEN
    INSERT INTO public.vendor_wallet_entries (
      id, vendor_id, order_id, order_number, payout_id, entry_type,
      gross_food_pesewas, commission_bps, commission_pesewas, net_amount_pesewas,
      platform_fee_pesewas, settles_at, reference, note
    )
    VALUES (
      'vw-' || replace(gen_random_uuid()::text, '-', ''),
      v_payout.vendor_id,
      NULL,
      '',
      v_payout.id,
      'payout_refund',
      0, 0, 0,
      v_payout.amount_pesewas,
      0,
      now(),
      v_payout.reference,
      coalesce(nullif(p_reason, ''), 'Payout reversed — funds returned to available wallet balance')
    );
  END IF;

  RETURN jsonb_build_object('duplicate', false, 'payout', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_resolve_vendor_payout(text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_resolve_vendor_payout(text, text, text, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.chopgate_process_korapay_transfer_webhook(
  p_reference text,
  p_provider_reference text,
  p_event text,
  p_data_status text,
  p_fee_pesewas integer DEFAULT 0,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payout public.vendor_payouts;
  v_next_status text;
  v_resolved jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO v_payout
  FROM public.vendor_payouts
  WHERE reference = p_reference OR (p_provider_reference <> '' AND provider_reference = p_provider_reference)
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'ignored', true, 'reason', 'Unknown payout reference');
  END IF;

  IF p_event = 'transfer.success' AND p_data_status = 'success' THEN
    v_next_status := 'paid';
  ELSIF p_event = 'transfer.failed' OR p_data_status = 'failed' THEN
    v_next_status := 'failed';
  ELSE
    RETURN jsonb_build_object('ok', true, 'ignored', true);
  END IF;

  v_resolved := public.chopgate_resolve_vendor_payout(
    v_payout.id,
    v_next_status,
    coalesce(p_provider_reference, ''),
    greatest(0, coalesce(p_fee_pesewas, 0)),
    coalesce(p_reason, 'KoraPay transfer failed')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'purpose', 'vendor_payout',
    'payoutId', v_payout.id,
    'reference', v_payout.reference,
    'status', v_next_status,
    'duplicate', coalesce((v_resolved->>'duplicate')::boolean, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_process_korapay_transfer_webhook(text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_process_korapay_transfer_webhook(text, text, text, text, integer, text) TO service_role;
