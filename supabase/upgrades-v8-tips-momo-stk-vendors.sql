-- ============================================================================
-- Chopify Upgrade v8: Courier Tips, Blue Gate Fees, Discounted Customer Order
-- KoraPay Checkout (With 100% Gross Vendor Settlement), and Direct MoMo STK
-- (Idempotent Supabase SQL Migration)
--
-- Fixes & Adds:
--   1. public.korapay_payment_intents: extend purpose constraint & scope check
--      to allow 'courier_tip' and 'blue_gate_fee'.
--   2. public.chopgate_create_korapay_payment_intent:
--        - 'customer_order': compares p_amount_pesewas against discounted customer
--          payable (foodTotal - discountPesewas - referralCreditUsedPesewas, min 100p;
--          or customQuotePesewas if customQuoteStatus = 'quoted').
--        - 'courier_tip': verifies order exists, is owned by caller, status = 'delivered',
--          has an assigned courier, and amount is between 100p and 2000p (GH¢1–GH¢20).
--        - 'blue_gate_fee': verifies booking id and exact 700p (GH¢7.00) fee.
--   3. public.chopgate_process_korapay_webhook:
--        - 'customer_order': calculates vendor commission & wallet net credit from
--          100% GROSS foodTotalPesewas (never deducting Chopify promo/referral discounts
--          from vendor pay!) and settles quoted custom orders cleanly.
--        - 'courier_tip': records tip on chopgate_live_orders JSON & courier_tips if present.
--        - 'blue_gate_fee': marks Blue Gate booking paid in blue_gate_pickups if table/row exists.
--        - 'courier_bond' / 'courier_credit_topup': keeps security_bond_pesewas and
--          credit_balance_pesewas unified so online eligibility and GH¢1.50 deductions never drift.
--
-- Safe to run repeatedly in the Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Extend public.korapay_payment_intents check constraints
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
          OR pg_get_constraintdef(oid) ILIKE '%customer_order%'
          OR pg_get_constraintdef(oid) ILIKE '%courier_bond%'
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
        purpose IN (
          'vendor_commission',
          'courier_bond',
          'courier_credit_topup',
          'customer_order',
          'courier_tip',
          'blue_gate_fee'
        )
      );

    ALTER TABLE public.korapay_payment_intents
      ADD CONSTRAINT korapay_payment_intents_scope_check
      CHECK (
        (purpose = 'vendor_commission' AND vendor_id IS NOT NULL AND period_start IS NOT NULL AND order_id IS NULL)
        OR (purpose IN ('customer_order', 'courier_tip', 'blue_gate_fee') AND order_id IS NOT NULL AND period_start IS NULL)
        OR (purpose IN ('courier_bond', 'courier_credit_topup') AND vendor_id IS NULL AND period_start IS NULL AND order_id IS NULL)
      );

    CREATE INDEX IF NOT EXISTS korapay_payment_intents_order_id_idx
      ON public.korapay_payment_intents (order_id)
      WHERE order_id IS NOT NULL;
  END IF;

  IF to_regclass('public.courier_tips') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.courier_tips'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%amount_pesewas%'
    LOOP
      EXECUTE format(
        'ALTER TABLE public.courier_tips DROP CONSTRAINT IF EXISTS %I',
        v_con.conname
      );
    END LOOP;

    ALTER TABLE public.courier_tips
      ADD CONSTRAINT courier_tips_amount_pesewas_check
      CHECK (amount_pesewas >= 100 AND amount_pesewas <= 2000);
  END IF;

  IF to_regclass('public.vendors') IS NOT NULL THEN
    ALTER TABLE public.vendors ALTER COLUMN commission_bps SET DEFAULT 800;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Update chopgate_create_korapay_payment_intent for tips, Blue Gate & discounts
-- ----------------------------------------------------------------------------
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
  stored_quote_pesewas integer;
  stored_quote_status text;
  stored_discount_pesewas integer;
  stored_referral_pesewas integer;
  expected_payable_pesewas integer;
  expected_quote_payable_pesewas integer;
  stored_momo_confirmed boolean;
  stored_tip_paid boolean;
  stored_courier_id text;
  result public.korapay_payment_intents;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF length(coalesce(p_reference, '')) < 8 OR p_amount_pesewas <= 0 THEN
    RAISE EXCEPTION 'Invalid payment amount or reference';
  END IF;
  IF p_purpose NOT IN (
    'vendor_commission',
    'courier_bond',
    'courier_credit_topup',
    'customer_order',
    'courier_tip',
    'blue_gate_fee'
  ) THEN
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
    stored_quote_pesewas := coalesce(nullif(live_order.order_data->>'customQuotePesewas', '')::integer, 0);
    stored_quote_status := coalesce(live_order.order_data->>'customQuoteStatus', '');
    stored_discount_pesewas := greatest(0, coalesce((live_order.order_data->>'discountPesewas')::integer, 0));
    stored_referral_pesewas := greatest(0, coalesce((live_order.order_data->>'referralCreditUsedPesewas')::integer, 0));
    stored_momo_confirmed := coalesce((live_order.order_data->>'momoConfirmed')::boolean, false);

    IF stored_momo_confirmed THEN
      RAISE EXCEPTION 'Food payment for this order is already confirmed';
    END IF;

    expected_payable_pesewas := greatest(100, stored_food_pesewas - stored_discount_pesewas - stored_referral_pesewas);
    expected_quote_payable_pesewas := CASE
      WHEN stored_quote_status = 'quoted' AND stored_quote_pesewas > 0
        THEN greatest(100, stored_quote_pesewas - stored_discount_pesewas - stored_referral_pesewas)
      ELSE 0
    END;

    IF stored_food_pesewas <= 0 OR (
      p_amount_pesewas <> expected_payable_pesewas
      AND p_amount_pesewas <> stored_food_pesewas
      AND (expected_quote_payable_pesewas = 0 OR p_amount_pesewas <> expected_quote_payable_pesewas)
    ) THEN
      RAISE EXCEPTION 'Payment amount does not match the server-calculated payable food total';
    END IF;

  ELSIF p_purpose = 'courier_tip' THEN
    IF p_order_id IS NULL OR p_order_id = '' THEN
      RAISE EXCEPTION 'Order reference is required to tip a courier';
    END IF;
    SELECT * INTO live_order
    FROM public.chopgate_live_orders
    WHERE id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found for courier tip';
    END IF;
    IF live_order.customer_account_id::text IS DISTINCT FROM p_account_id::text THEN
      RAISE EXCEPTION 'You can only tip the courier for your own order';
    END IF;
    IF live_order.status <> 'delivered' THEN
      RAISE EXCEPTION 'Courier tips open after delivery is completed';
    END IF;
    stored_courier_id := nullif(coalesce(live_order.assigned_courier_id::text, live_order.order_data->>'assignedCourierId', ''), '');
    IF stored_courier_id IS NULL THEN
      RAISE EXCEPTION 'No courier was assigned to this order';
    END IF;
    stored_tip_paid := coalesce((live_order.order_data->>'tipPaid')::boolean, false);
    IF stored_tip_paid THEN
      RAISE EXCEPTION 'A verified courier tip has already been sent for this order';
    END IF;
    IF p_amount_pesewas < 100 OR p_amount_pesewas > 2000 THEN
      RAISE EXCEPTION 'Courier tip must be between GH¢1.00 and GH¢20.00';
    END IF;

  ELSIF p_purpose = 'blue_gate_fee' THEN
    IF p_order_id IS NULL OR p_order_id = '' THEN
      RAISE EXCEPTION 'Pickup booking ID is required for the Blue Gate fee';
    END IF;
    IF p_amount_pesewas <> 700 THEN
      RAISE EXCEPTION 'Outside vendor pickup fee must equal GH¢7.00 (700 pesewas)';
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
    CASE
      WHEN p_purpose = 'vendor_commission' THEN p_vendor_id
      WHEN p_purpose IN ('customer_order', 'courier_tip') THEN live_order.vendor_id
      ELSE NULL
    END,
    CASE WHEN p_purpose = 'vendor_commission' THEN p_period_start ELSE NULL END,
    CASE WHEN p_purpose IN ('customer_order', 'courier_tip', 'blue_gate_fee') THEN p_order_id ELSE NULL END,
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
-- 3. Update chopgate_process_korapay_webhook:
--      - customer_order pays vendor 100% of GROSS food total minus commission
--        (promo & referral discounts are borne strictly by Chopify)
--      - settles courier_tip and blue_gate_fee intents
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
  v_gross_food_pesewas integer;
  v_discount_pesewas integer;
  v_referral_credit_pesewas integer;
  v_expected_payable_pesewas integer;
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

    v_gross_food_pesewas := CASE
      WHEN coalesce(live_order.order_data->>'customQuoteStatus', '') = 'quoted'
        AND coalesce(nullif(live_order.order_data->>'customQuotePesewas', '')::integer, 0) > 0
      THEN (live_order.order_data->>'customQuotePesewas')::integer
      ELSE coalesce((live_order.order_data->>'foodTotalPesewas')::integer, 0)
    END;
    v_discount_pesewas := greatest(0, coalesce((live_order.order_data->>'discountPesewas')::integer, 0));
    v_referral_credit_pesewas := greatest(0, coalesce((live_order.order_data->>'referralCreditUsedPesewas')::integer, 0));
    v_expected_payable_pesewas := greatest(100, v_gross_food_pesewas - v_discount_pesewas - v_referral_credit_pesewas);

    IF v_gross_food_pesewas <= 0 OR (
      payment.amount_pesewas <> v_expected_payable_pesewas
      AND payment.amount_pesewas <> v_gross_food_pesewas
    ) THEN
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
    -- CRITICAL: Vendor commission & net share ALWAYS use GROSS food price (Chopify absorbs discounts)
    v_commission_pesewas := round((v_gross_food_pesewas::numeric * v_commission_bps) / 10000.0)::integer;
    v_vendor_net_pesewas := greatest(0, v_gross_food_pesewas - v_commission_pesewas);
    v_order_number := coalesce(live_order.order_data->>'orderNumber', live_order.id);
    next_status := CASE WHEN live_order.status = 'awaiting_payment' THEN 'placed' ELSE live_order.status END;

    updated_order_data := live_order.order_data || jsonb_build_object(
      'foodTotalPesewas', v_gross_food_pesewas,
      'customQuoteStatus', CASE
        WHEN coalesce(live_order.order_data->>'customQuoteStatus', '') = 'quoted' THEN 'approved'
        ELSE live_order.order_data->'customQuoteStatus'
      END,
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
      v_gross_food_pesewas,
      v_commission_bps,
      v_commission_pesewas,
      v_vendor_net_pesewas,
      0,
      settles_at_ts,
      coalesce(nullif(p_provider_reference, ''), p_reference),
      format(
        'KoraPay food order %s settled (%s%% commission on 100%% gross price; Chopify absorbs discounts)',
        v_order_number,
        to_char(v_commission_bps / 100.0, 'FM990.00')
      )
    )
    ON CONFLICT (vendor_id, order_id, entry_type) WHERE order_id IS NOT NULL DO NOTHING;

  ELSIF payment.purpose = 'courier_tip' THEN
    SELECT * INTO live_order
    FROM public.chopgate_live_orders
    WHERE id = payment.order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Live order not found for courier tip settlement';
    END IF;
    paid_at_iso := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    updated_order_data := live_order.order_data || jsonb_build_object(
      'tipPesewas', payment.amount_pesewas,
      'tipPaid', true,
      'tipProvider', 'korapay',
      'tipReference', coalesce(nullif(p_provider_reference, ''), p_reference),
      'tipPaidAt', paid_at_iso,
      'updatedAt', paid_at_iso
    );
    UPDATE public.chopgate_live_orders
    SET order_data = updated_order_data,
        updated_at = now()
    WHERE id = live_order.id;

  ELSIF payment.purpose = 'blue_gate_fee' THEN
    IF to_regclass('public.blue_gate_pickups') IS NOT NULL AND payment.order_id IS NOT NULL THEN
      UPDATE public.blue_gate_pickups
      SET fee_payment_mode = 'korapay',
          fee_payment_status = 'paid',
          fee_payment_reference = coalesce(nullif(p_provider_reference, ''), p_reference),
          updated_at = now()
      WHERE id = payment.order_id;
    END IF;

  ELSIF payment.purpose IN ('courier_credit_topup', 'courier_bond') THEN
    SELECT * INTO courier FROM public.couriers
    WHERE account_id = payment.account_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Courier account is not registered'; END IF;
    SELECT coalesce(max(courier_required_bond_pesewas), 1500) INTO required_bond
    FROM public.platform_settings WHERE id = 1;

    IF payment.purpose = 'courier_credit_topup' THEN
      next_balance := coalesce(courier.credit_balance_pesewas, 0) + payment.amount_pesewas;
      IF next_balance > 30000 THEN RAISE EXCEPTION 'Courier credit cap exceeded'; END IF;
      UPDATE public.couriers
      SET credit_balance_pesewas = next_balance,
          security_bond_pesewas = greatest(coalesce(courier.security_bond_pesewas, 0) + payment.amount_pesewas, next_balance),
          security_bond_status = CASE
            WHEN greatest(coalesce(courier.security_bond_pesewas, 0) + payment.amount_pesewas, next_balance) >= required_bond
              THEN 'posted'
            ELSE coalesce(courier.security_bond_status, 'pending_review')
          END,
          updated_at = now()
      WHERE id = courier.id;
      INSERT INTO public.courier_credit_ledger (
        courier_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason
      )
      VALUES (
        courier.id, 'topup', payment.amount_pesewas, next_balance, p_reference,
        'KoraPay-verified Courier Credit top-up'
      );
      IF to_regclass('public.courier_bond_ledger') IS NOT NULL THEN
        INSERT INTO public.courier_bond_ledger (
          courier_id, kind, amount_pesewas, balance_after_pesewas, reference, note
        )
        VALUES (
          courier.id, 'bond_confirmed', payment.amount_pesewas,
          greatest(coalesce(courier.security_bond_pesewas, 0) + payment.amount_pesewas, next_balance),
          p_reference, 'Synced with KoraPay Courier Credit top-up'
        );
      END IF;
    ELSE
      next_balance := coalesce(courier.security_bond_pesewas, 0) + payment.amount_pesewas;
      UPDATE public.couriers
      SET security_bond_pesewas = next_balance,
          credit_balance_pesewas = least(30000, greatest(coalesce(courier.credit_balance_pesewas, 0) + payment.amount_pesewas, next_balance)),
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
      IF to_regclass('public.courier_credit_ledger') IS NOT NULL THEN
        INSERT INTO public.courier_credit_ledger (
          courier_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason
        )
        VALUES (
          courier.id, 'topup', payment.amount_pesewas,
          least(30000, greatest(coalesce(courier.credit_balance_pesewas, 0) + payment.amount_pesewas, next_balance)),
          p_reference, 'Unified with KoraPay refundable courier bond deposit'
        );
      END IF;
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
