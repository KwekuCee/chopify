-- ============================================================================
-- Chopify — Supabase Upgrade v12:
--   Security hardening, 20% Security Bond commission, Two-Tier Dispatch schema,
--   OTP rate-limit columns, combined Moolre food+delivery checkout, and
--   FK-safe admin hard order deletion.
--
-- Safe & idempotent: can be re-run multiple times in Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Raise commission_bps CHECK constraints from 0..1500 to 0..5000 (up to 50%)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_constraint record;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'vendors',
    'admin_settings',
    'preview_orders',
    'vendor_commission_statements'
  ] LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      FOR v_constraint IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = ('public.' || v_table)::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%commission_bps%'
      LOOP
        EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_table, v_constraint.conname);
      END LOOP;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_table AND column_name = 'commission_bps'
      ) THEN
        EXECUTE format(
          'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (commission_bps >= 0 AND commission_bps <= 5000)',
          v_table,
          v_table || '_commission_bps_range_check'
        );
      END IF;
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Add missing platform_settings columns for two-tier dispatch & EOD window
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.platform_settings') IS NOT NULL THEN
    ALTER TABLE public.platform_settings
      ADD COLUMN IF NOT EXISTS courier_commission_bps integer NOT NULL DEFAULT 2000,
      ADD COLUMN IF NOT EXISTS eod_withdrawal_unlock_hour_ghana integer NOT NULL DEFAULT 18,
      ADD COLUMN IF NOT EXISTS outside_delivery_fee_pesewas integer NOT NULL DEFAULT 2000,
      ADD COLUMN IF NOT EXISTS foot_courier_break_fee_pesewas integer NOT NULL DEFAULT 500,
      ADD COLUMN IF NOT EXISTS foot_courier_off_break_fee_pesewas integer NOT NULL DEFAULT 700;

    ALTER TABLE public.platform_settings
      DROP CONSTRAINT IF EXISTS platform_settings_courier_commission_bps_check;
    ALTER TABLE public.platform_settings
      ADD CONSTRAINT platform_settings_courier_commission_bps_check
      CHECK (courier_commission_bps >= 0 AND courier_commission_bps <= 5000);

    ALTER TABLE public.platform_settings
      DROP CONSTRAINT IF EXISTS platform_settings_eod_unlock_hour_check;
    ALTER TABLE public.platform_settings
      ADD CONSTRAINT platform_settings_eod_unlock_hour_check
      CHECK (eod_withdrawal_unlock_hour_ghana >= 0 AND eod_withdrawal_unlock_hour_ghana <= 23);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Add missing couriers columns for institutional two-tier & low-bond alert
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.couriers') IS NOT NULL THEN
    ALTER TABLE public.couriers
      ADD COLUMN IF NOT EXISTS courier_tier text NOT NULL DEFAULT 'outside_rider',
      ADD COLUMN IF NOT EXISTS assigned_institution_id text,
      ADD COLUMN IF NOT EXISTS assigned_gate_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS institution_access_note text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS operating_zones jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS low_bond_alert_threshold_pesewas integer NOT NULL DEFAULT 500;

    ALTER TABLE public.couriers
      DROP CONSTRAINT IF EXISTS couriers_courier_tier_check;
    ALTER TABLE public.couriers
      ADD CONSTRAINT couriers_courier_tier_check
      CHECK (courier_tier IN ('outside_rider', 'institutional_foot'));

    ALTER TABLE public.couriers
      DROP CONSTRAINT IF EXISTS couriers_low_bond_threshold_check;
    ALTER TABLE public.couriers
      ADD CONSTRAINT couriers_low_bond_threshold_check
      CHECK (low_bond_alert_threshold_pesewas >= 0 AND low_bond_alert_threshold_pesewas <= 100000);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Add OTP resend/rate-limit persistence columns on otp_challenges
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.otp_challenges') IS NOT NULL THEN
    ALTER TABLE public.otp_challenges
      ADD COLUMN IF NOT EXISTS last_requested_at bigint,
      ADD COLUMN IF NOT EXISTS window_start_at bigint,
      ADD COLUMN IF NOT EXISTS request_count integer NOT NULL DEFAULT 0;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Relax blue_gate_pickups delivery fee constraint & ensure fee payment cols
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_constraint record;
BEGIN
  IF to_regclass('public.blue_gate_pickups') IS NOT NULL THEN
    ALTER TABLE public.blue_gate_pickups
      ADD COLUMN IF NOT EXISTS fee_payment_mode text NOT NULL DEFAULT 'cash_on_delivery',
      ADD COLUMN IF NOT EXISTS fee_payment_status text NOT NULL DEFAULT 'unpaid',
      ADD COLUMN IF NOT EXISTS fee_payment_reference text;

    FOR v_constraint IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.blue_gate_pickups'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%delivery_fee_pesewas%'
    LOOP
      EXECUTE format('ALTER TABLE public.blue_gate_pickups DROP CONSTRAINT IF EXISTS %I', v_constraint.conname);
    END LOOP;

    ALTER TABLE public.blue_gate_pickups
      ADD CONSTRAINT blue_gate_pickups_delivery_fee_pesewas_check
      CHECK (delivery_fee_pesewas >= 500 AND delivery_fee_pesewas <= 5000);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Ensure courier_bond_ledger.kind permits 'service_charge_deducted'
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_constraint record;
BEGIN
  IF to_regclass('public.courier_bond_ledger') IS NOT NULL THEN
    FOR v_constraint IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.courier_bond_ledger'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%kind%'
    LOOP
      EXECUTE format('ALTER TABLE public.courier_bond_ledger DROP CONSTRAINT IF EXISTS %I', v_constraint.conname);
    END LOOP;

    ALTER TABLE public.courier_bond_ledger
      ADD CONSTRAINT courier_bond_ledger_kind_check
      CHECK (
        kind IN (
          'bond_submitted',
          'bond_confirmed',
          'bond_rejected',
          'bond_refunded',
          'bond_forfeited',
          'bond_adjusted',
          'service_charge_deducted'
        )
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Security Bond deduction RPCs (clamps at 0, flips status to 'unpaid' at 0)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chopgate_settle_courier_delivery_charge(
  p_order_id text,
  p_expected_updated_at timestamptz,
  p_order_data jsonb,
  p_courier_account_id uuid,
  p_charge_pesewas integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  live_order public.chopgate_live_orders;
  courier public.couriers;
  order_ref text;
  order_ref_scoped text;
  already_charged boolean := false;
  safe_charge integer := GREATEST(0, COALESCE(p_charge_pesewas, 0));
  deducted integer := 0;
  next_bond_balance integer := 0;
  next_bond_status text := 'unpaid';
  new_updated_at timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT * INTO live_order
  FROM public.chopgate_live_orders
  WHERE id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF live_order.status = 'delivered' THEN
    SELECT * INTO courier FROM public.couriers WHERE account_id = p_courier_account_id;
    RETURN jsonb_build_object(
      'alreadyDelivered', true,
      'bondBalancePesewas', COALESCE(courier.security_bond_pesewas, 0),
      'bondStatus', COALESCE(courier.security_bond_status, 'unpaid'),
      'balancePesewas', COALESCE(courier.security_bond_pesewas, 0)
    );
  END IF;

  IF p_expected_updated_at IS NOT NULL AND live_order.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Order was updated elsewhere. Refresh and try again.';
  END IF;

  SELECT * INTO courier
  FROM public.couriers
  WHERE account_id = p_courier_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Courier account not found';
  END IF;

  order_ref := 'delivery:' || COALESCE(NULLIF(p_order_data->>'orderNumber', ''), p_order_id);
  order_ref_scoped := order_ref || ':' || substr(p_courier_account_id::text, 1, 6);
  new_updated_at := COALESCE((p_order_data->>'updatedAt')::timestamptz, now());

  SELECT EXISTS (
    SELECT 1
    FROM public.courier_bond_ledger
    WHERE courier_id = courier.id
      AND kind = 'service_charge_deducted'
      AND (reference = order_ref OR reference = order_ref_scoped OR reference = 'delivery:' || p_order_id)
  ) INTO already_charged;

  next_bond_balance := GREATEST(0, COALESCE(courier.security_bond_pesewas, 0));
  next_bond_status := COALESCE(courier.security_bond_status, 'unpaid');

  IF NOT already_charged AND safe_charge > 0 THEN
    deducted := LEAST(next_bond_balance, safe_charge);
    next_bond_balance := GREATEST(0, next_bond_balance - deducted);
    next_bond_status := CASE
      WHEN next_bond_balance <= 0 THEN 'unpaid'
      ELSE next_bond_status
    END;

    UPDATE public.couriers
    SET security_bond_pesewas = next_bond_balance,
        credit_balance_pesewas = GREATEST(0, COALESCE(credit_balance_pesewas, next_bond_balance + deducted) - deducted),
        security_bond_status = next_bond_status,
        updated_at = now()
    WHERE id = courier.id;

    IF deducted > 0 THEN
      INSERT INTO public.courier_bond_ledger (
        courier_id, kind, amount_pesewas, balance_after_pesewas, reference, note
      )
      VALUES (
        courier.id,
        'service_charge_deducted',
        -deducted,
        next_bond_balance,
        order_ref_scoped,
        format('GH¢%s platform fee deducted from Security Bond for completed delivery', to_char(deducted / 100.0, 'FM999990.00'))
      );
    END IF;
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

CREATE OR REPLACE FUNCTION public.chopgate_deduct_courier_bond_commission(
  p_courier_account_id uuid,
  p_charge_pesewas integer,
  p_reference text,
  p_note text DEFAULT 'Platform commission deducted from Security Bond'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  courier public.couriers;
  safe_charge integer := GREATEST(0, COALESCE(p_charge_pesewas, 0));
  already_deducted boolean := false;
  deducted integer := 0;
  next_bond_balance integer := 0;
  next_bond_status text := 'unpaid';
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT * INTO courier
  FROM public.couriers
  WHERE account_id = p_courier_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Courier account not found';
  END IF;

  next_bond_balance := GREATEST(0, COALESCE(courier.security_bond_pesewas, 0));
  next_bond_status := COALESCE(courier.security_bond_status, 'unpaid');

  SELECT EXISTS (
    SELECT 1
    FROM public.courier_bond_ledger
    WHERE courier_id = courier.id
      AND kind = 'service_charge_deducted'
      AND reference = p_reference
  ) INTO already_deducted;

  IF already_deducted OR safe_charge = 0 THEN
    RETURN jsonb_build_object(
      'alreadyDeducted', already_deducted,
      'bondBalancePesewas', next_bond_balance,
      'bondStatus', next_bond_status,
      'balancePesewas', next_bond_balance
    );
  END IF;

  deducted := LEAST(next_bond_balance, safe_charge);
  next_bond_balance := GREATEST(0, next_bond_balance - deducted);
  next_bond_status := CASE
    WHEN next_bond_balance <= 0 THEN 'unpaid'
    ELSE next_bond_status
  END;

  UPDATE public.couriers
  SET security_bond_pesewas = next_bond_balance,
      credit_balance_pesewas = GREATEST(0, COALESCE(credit_balance_pesewas, next_bond_balance + deducted) - deducted),
      security_bond_status = next_bond_status,
      updated_at = now()
  WHERE id = courier.id;

  IF deducted > 0 THEN
    INSERT INTO public.courier_bond_ledger (
      courier_id, kind, amount_pesewas, balance_after_pesewas, reference, note
    )
    VALUES (
      courier.id,
      'service_charge_deducted',
      -deducted,
      next_bond_balance,
      p_reference,
      COALESCE(NULLIF(p_note, ''), 'Platform commission deducted from Security Bond')
    );
  END IF;

  RETURN jsonb_build_object(
    'alreadyDeducted', false,
    'deductedPesewas', deducted,
    'bondBalancePesewas', next_bond_balance,
    'bondStatus', next_bond_status,
    'balancePesewas', next_bond_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_deduct_courier_bond_commission(uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_deduct_courier_bond_commission(uuid, integer, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Drop stale 6-arg overload & update payment intent/webhook for Moolre
--    combined food + delivery fee checkout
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
  stored_delivery_fee_pesewas integer;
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
    stored_delivery_fee_pesewas := greatest(0, coalesce((live_order.order_data->>'deliveryFeePesewas')::integer, 0));
    stored_quote_pesewas := coalesce(nullif(live_order.order_data->>'customQuotePesewas', '')::integer, 0);
    stored_quote_status := coalesce(live_order.order_data->>'customQuoteStatus', '');
    stored_discount_pesewas := greatest(0, coalesce((live_order.order_data->>'discountPesewas')::integer, 0));
    stored_referral_pesewas := greatest(0, coalesce((live_order.order_data->>'referralCreditUsedPesewas')::integer, 0));
    stored_momo_confirmed := coalesce((live_order.order_data->>'momoConfirmed')::boolean, false);

    IF stored_momo_confirmed THEN
      RAISE EXCEPTION 'Payment for this order is already confirmed';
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
      AND p_amount_pesewas <> (expected_payable_pesewas + stored_delivery_fee_pesewas)
      AND p_amount_pesewas <> (stored_food_pesewas + stored_delivery_fee_pesewas)
      AND (
        expected_quote_payable_pesewas = 0 OR (
          p_amount_pesewas <> expected_quote_payable_pesewas
          AND p_amount_pesewas <> (expected_quote_payable_pesewas + stored_delivery_fee_pesewas)
        )
      )
    ) THEN
      RAISE EXCEPTION 'Payment amount does not match the server-calculated order total';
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
    IF p_amount_pesewas < 500 OR p_amount_pesewas > 5000 THEN
      RAISE EXCEPTION 'Outside vendor pickup fee must be between GH¢5.00 and GH¢50.00';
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
  v_delivery_fee_pesewas integer;
  v_includes_delivery boolean;
  v_discount_pesewas integer;
  v_referral_credit_pesewas integer;
  v_expected_payable_pesewas integer;
  v_commission_bps integer;
  v_commission_pesewas integer;
  v_vendor_net_pesewas integer;
  v_order_number text;
  v_vendor_rate integer;
  v_provider text;
  updated_order_data jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO payment
  FROM public.korapay_payment_intents
  WHERE reference = p_reference
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown payment reference'; END IF;
  IF payment.status = 'succeeded' THEN
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'status', 'succeeded',
      'purpose', payment.purpose, 'orderId', payment.order_id,
      'accountId', payment.account_id, 'reference', payment.reference
    );
  END IF;
  IF payment.status = 'failed' THEN
    RETURN jsonb_build_object(
      'ok', true, 'duplicate', true, 'status', 'failed',
      'purpose', payment.purpose, 'orderId', payment.order_id,
      'accountId', payment.account_id, 'reference', payment.reference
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
      'purpose', payment.purpose, 'orderId', payment.order_id,
      'accountId', payment.account_id, 'reference', payment.reference
    );
  END IF;

  IF p_event <> 'charge.success' OR p_data_status <> 'success' THEN
    RAISE EXCEPTION 'Unsupported payment event';
  END IF;
  IF p_currency <> 'GHS' OR p_amount_pesewas <> payment.amount_pesewas THEN
    RAISE EXCEPTION 'Payment amount or currency does not match payment intent';
  END IF;

  IF payment.purpose = 'customer_order' THEN
    SELECT * INTO live_order
    FROM public.chopgate_live_orders
    WHERE id = payment.order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Live order not found for payment settlement';
    END IF;

    v_gross_food_pesewas := CASE
      WHEN coalesce(live_order.order_data->>'customQuoteStatus', '') = 'quoted'
        AND coalesce(nullif(live_order.order_data->>'customQuotePesewas', '')::integer, 0) > 0
      THEN (live_order.order_data->>'customQuotePesewas')::integer
      ELSE coalesce((live_order.order_data->>'foodTotalPesewas')::integer, 0)
    END;
    v_delivery_fee_pesewas := greatest(0, coalesce((live_order.order_data->>'deliveryFeePesewas')::integer, 0));
    v_discount_pesewas := greatest(0, coalesce((live_order.order_data->>'discountPesewas')::integer, 0));
    v_referral_credit_pesewas := greatest(0, coalesce((live_order.order_data->>'referralCreditUsedPesewas')::integer, 0));
    v_expected_payable_pesewas := greatest(100, v_gross_food_pesewas - v_discount_pesewas - v_referral_credit_pesewas);

    v_includes_delivery := (
      v_delivery_fee_pesewas > 0 AND (
        payment.amount_pesewas = (v_expected_payable_pesewas + v_delivery_fee_pesewas)
        OR payment.amount_pesewas = (v_gross_food_pesewas + v_delivery_fee_pesewas)
      )
    );

    IF v_gross_food_pesewas <= 0 OR (
      payment.amount_pesewas <> v_expected_payable_pesewas
      AND payment.amount_pesewas <> v_gross_food_pesewas
      AND NOT v_includes_delivery
    ) THEN
      RAISE EXCEPTION 'Order total does not match payment intent';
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
        5000,
        coalesce(
          nullif(live_order.order_data->>'commissionBpsSnapshot', '')::integer,
          v_vendor_rate,
          800
        )
      )
    );
    -- Vendor commission & net share ALWAYS use GROSS food price (never delivery fee; Chopify absorbs discounts).
    v_commission_pesewas := round((v_gross_food_pesewas::numeric * v_commission_bps) / 10000.0)::integer;
    v_vendor_net_pesewas := greatest(0, v_gross_food_pesewas - v_commission_pesewas);
    v_order_number := coalesce(live_order.order_data->>'orderNumber', live_order.id);
    next_status := CASE WHEN live_order.status = 'awaiting_payment' THEN 'placed' ELSE live_order.status END;
    v_provider := CASE
      WHEN coalesce(live_order.order_data->>'paymentProvider', '') = 'moolre' THEN 'moolre'
      ELSE 'korapay'
    END;

    updated_order_data := live_order.order_data || jsonb_build_object(
      'foodTotalPesewas', v_gross_food_pesewas,
      'customQuoteStatus', CASE
        WHEN coalesce(live_order.order_data->>'customQuoteStatus', '') = 'quoted' THEN 'approved'
        ELSE live_order.order_data->'customQuoteStatus'
      END,
      'paymentProvider', v_provider,
      'deliveryFeePrepaid', CASE
        WHEN v_includes_delivery THEN true
        ELSE coalesce((live_order.order_data->>'deliveryFeePrepaid')::boolean, false)
      END,
      'deliveryFeePaymentMode', CASE
        WHEN v_includes_delivery THEN 'moolre'
        ELSE coalesce(live_order.order_data->>'deliveryFeePaymentMode', 'cash_on_delivery')
      END,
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
        'Moolre food order %s settled (%s%% commission on 100%% gross food price)',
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
      'tipProvider', 'moolre',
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
      SET fee_payment_mode = 'moolre',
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
        'Moolre-verified Courier Credit top-up'
      );
      IF to_regclass('public.courier_bond_ledger') IS NOT NULL THEN
        INSERT INTO public.courier_bond_ledger (
          courier_id, kind, amount_pesewas, balance_after_pesewas, reference, note
        )
        VALUES (
          courier.id, 'bond_confirmed', payment.amount_pesewas,
          greatest(coalesce(courier.security_bond_pesewas, 0) + payment.amount_pesewas, next_balance),
          p_reference, 'Synced with Moolre Courier Credit top-up'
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
        'Moolre-verified refundable courier bond deposit'
      );
      IF to_regclass('public.courier_credit_ledger') IS NOT NULL THEN
        INSERT INTO public.courier_credit_ledger (
          courier_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason
        )
        VALUES (
          courier.id, 'topup', payment.amount_pesewas,
          least(30000, greatest(coalesce(courier.credit_balance_pesewas, 0) + payment.amount_pesewas, next_balance)),
          p_reference, 'Unified with Moolre refundable courier bond deposit'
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
            ELSE 'Weekly commission paid through Moolre.'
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
    'purpose', payment.purpose, 'orderId', payment.order_id,
    'accountId', payment.account_id, 'reference', payment.reference
  );
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_process_korapay_webhook(text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chopgate_process_korapay_webhook(text, text, text, text, integer, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 9. Tighten privileges & Realtime exposure
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.portal_accounts') IS NOT NULL THEN
    REVOKE UPDATE ON public.portal_accounts FROM authenticated;
    REVOKE UPDATE ON public.portal_accounts FROM anon;
  END IF;

  IF to_regclass('public.chopgate_order_events') IS NOT NULL THEN
    REVOKE SELECT ON public.chopgate_order_events FROM anon;
    DROP POLICY IF EXISTS "Public read order events" ON public.chopgate_order_events;
    DROP POLICY IF EXISTS "Anon read order events" ON public.chopgate_order_events;
    DROP POLICY IF EXISTS "Authenticated read order events" ON public.chopgate_order_events;
    CREATE POLICY "Authenticated read order events"
      ON public.chopgate_order_events
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'chopgate_live_orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.chopgate_live_orders;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 10. FK-safe cleanup inside admin_hard_delete_order
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_hard_delete_order(
  p_order_id text,
  p_order_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_live integer := 0;
  v_deleted_orders integer := 0;
  v_deleted_preview integer := 0;
  v_ref text := COALESCE(NULLIF(trim(p_order_number), ''), p_order_id);
BEGIN
  IF NOT public.is_ops_admin() THEN
    RAISE EXCEPTION 'Only an authorized Chopify Admin can permanently delete orders.';
  END IF;

  IF to_regclass('public.courier_tips') IS NOT NULL THEN
    DELETE FROM public.courier_tips
    WHERE order_id = p_order_id
       OR (p_order_number IS NOT NULL AND order_number = p_order_number);
  END IF;

  IF to_regclass('public.vendor_wallet_entries') IS NOT NULL THEN
    DELETE FROM public.vendor_wallet_entries
    WHERE order_id = p_order_id
       OR (p_order_number IS NOT NULL AND order_number = p_order_number);
  END IF;

  IF to_regclass('public.vendor_ratings') IS NOT NULL THEN
    DELETE FROM public.vendor_ratings WHERE order_id = p_order_id;
  END IF;

  IF to_regclass('public.courier_ratings') IS NOT NULL THEN
    DELETE FROM public.courier_ratings WHERE order_id = p_order_id;
  END IF;

  IF to_regclass('public.order_audit_log') IS NOT NULL THEN
    DELETE FROM public.order_audit_log
    WHERE order_id::text = p_order_id
       OR (p_order_number IS NOT NULL AND order_number = p_order_number);
  END IF;

  IF to_regclass('public.sms_dispatch_alerts') IS NOT NULL THEN
    DELETE FROM public.sms_dispatch_alerts
    WHERE order_id = p_order_id
       OR (p_order_number IS NOT NULL AND order_number = p_order_number);
  END IF;

  IF to_regclass('public.chopgate_live_orders') IS NOT NULL THEN
    DELETE FROM public.chopgate_live_orders
    WHERE id = p_order_id
       OR (p_order_number IS NOT NULL AND order_data ->> 'orderNumber' = p_order_number);
    GET DIAGNOSTICS v_deleted_live = ROW_COUNT;
  END IF;

  IF to_regclass('public.orders') IS NOT NULL THEN
    BEGIN
      DELETE FROM public.orders WHERE id::text = p_order_id;
      GET DIAGNOSTICS v_deleted_orders = ROW_COUNT;
    EXCEPTION WHEN invalid_text_representation THEN
      v_deleted_orders := 0;
    END;
  END IF;

  IF to_regclass('public.preview_orders') IS NOT NULL THEN
    DELETE FROM public.preview_orders
    WHERE id::text = p_order_id
       OR (p_order_number IS NOT NULL AND order_number = p_order_number);
    GET DIAGNOSTICS v_deleted_preview = ROW_COUNT;
  END IF;

  IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
    INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
    VALUES (
      COALESCE(auth.uid()::text, 'service_role'),
      'hard_delete_order',
      'order',
      v_ref,
      jsonb_build_object(
        'order_id', p_order_id,
        'order_number', v_ref,
        'deleted_live', v_deleted_live,
        'deleted_orders', v_deleted_orders,
        'deleted_preview', v_deleted_preview
      )
    );
  END IF;

  IF to_regclass('public.ops_audit_log') IS NOT NULL THEN
    INSERT INTO public.ops_audit_log (id, actor, order_number, event, reason, created_at)
    VALUES (
      'aud-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
      'Admin',
      v_ref,
      'Order permanently deleted',
      format('Admin permanently wiped order %s and related child records from active storage.', v_ref),
      now()
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'deleted_live', v_deleted_live,
    'deleted_orders', v_deleted_orders,
    'deleted_preview', v_deleted_preview
  );
END;
$$;
