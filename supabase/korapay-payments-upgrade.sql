-- Apply after supabase_ops_schema.sql and supabase/operations-reliability-upgrade.sql.
-- KoraPay credentials stay server-side; this schema only stores references and ledger entries.

BEGIN;

ALTER TABLE public.vendors
  ALTER COLUMN commission_bps SET DEFAULT 800,
  DROP CONSTRAINT IF EXISTS vendors_commission_bps_check,
  ADD CONSTRAINT vendors_commission_bps_check CHECK (commission_bps BETWEEN 0 AND 1500),
  ADD COLUMN IF NOT EXISTS billing_pause_reason text NOT NULL DEFAULT 'none'
    CHECK (billing_pause_reason IN ('none', 'unpaid_commission', 'admin'));

ALTER TABLE public.admin_settings
  ALTER COLUMN default_commission_bps SET DEFAULT 800,
  DROP CONSTRAINT IF EXISTS admin_settings_default_commission_bps_check,
  ADD CONSTRAINT admin_settings_default_commission_bps_check
    CHECK (default_commission_bps BETWEEN 0 AND 1500);

ALTER TABLE public.preview_orders
  ALTER COLUMN commission_bps_snapshot SET DEFAULT 800,
  DROP CONSTRAINT IF EXISTS preview_orders_commission_bps_snapshot_check,
  ADD CONSTRAINT preview_orders_commission_bps_snapshot_check
    CHECK (commission_bps_snapshot BETWEEN 0 AND 1500);

UPDATE public.vendors SET commission_bps = 800 WHERE commission_bps = 1000;
UPDATE public.admin_settings SET default_commission_bps = 800 WHERE default_commission_bps = 1000;

ALTER TABLE public.vendor_settlements
  ADD COLUMN IF NOT EXISTS pause_reason text NOT NULL DEFAULT 'none'
    CHECK (pause_reason IN ('none', 'unpaid_commission', 'admin'));

CREATE TABLE IF NOT EXISTS public.vendor_commission_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  order_count integer NOT NULL DEFAULT 0 CHECK (order_count >= 0),
  food_subtotal_pesewas integer NOT NULL DEFAULT 0 CHECK (food_subtotal_pesewas >= 0),
  commission_bps integer NOT NULL DEFAULT 800 CHECK (commission_bps BETWEEN 0 AND 1500),
  amount_due_pesewas integer NOT NULL DEFAULT 0 CHECK (amount_due_pesewas >= 0),
  status text NOT NULL DEFAULT 'accruing'
    CHECK (status IN ('accruing', 'issued', 'grace', 'overdue', 'paid')),
  issued_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  grace_until timestamptz NOT NULL,
  payment_reference text,
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, period_start)
);

CREATE TABLE IF NOT EXISTS public.korapay_payment_intents (
  reference text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.portal_accounts(id) ON DELETE RESTRICT,
  purpose text NOT NULL CHECK (
    purpose IN ('vendor_commission', 'courier_bond', 'courier_credit_topup')
  ),
  vendor_id text,
  period_start date,
  amount_pesewas integer NOT NULL CHECK (amount_pesewas > 0),
  currency text NOT NULL DEFAULT 'GHS' CHECK (currency = 'GHS'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  provider_reference text,
  checkout_url text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (purpose = 'vendor_commission' AND vendor_id IS NOT NULL AND period_start IS NOT NULL)
    OR (purpose <> 'vendor_commission' AND vendor_id IS NULL AND period_start IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS korapay_payment_intents_account_created_idx
  ON public.korapay_payment_intents (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS korapay_payment_intents_purpose_status_idx
  ON public.korapay_payment_intents (purpose, status, created_at DESC);

ALTER TABLE public.vendor_commission_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.korapay_payment_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendor_commission_statements, public.korapay_payment_intents
  FROM anon, authenticated;
GRANT ALL ON public.vendor_commission_statements, public.korapay_payment_intents TO service_role;

CREATE OR REPLACE FUNCTION public.chopgate_upsert_vendor_commission_statement(
  p_vendor_id text,
  p_period_start date,
  p_period_end date,
  p_order_count integer,
  p_food_subtotal_pesewas integer,
  p_amount_due_pesewas integer,
  p_issued_at timestamptz,
  p_due_at timestamptz,
  p_grace_until timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  result public.vendor_commission_statements;
  mapped_settlement_status text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_vendor_id IS NULL OR p_vendor_id = '' OR p_period_end < p_period_start
     OR p_order_count < 0 OR p_food_subtotal_pesewas < 0 OR p_amount_due_pesewas < 0 THEN
    RAISE EXCEPTION 'Invalid commission statement';
  END IF;

  UPDATE public.vendor_commission_statements
  SET status = CASE
        WHEN now() >= grace_until AND amount_due_pesewas > 0 THEN 'overdue'
        WHEN now() >= due_at THEN 'grace'
        WHEN now() >= issued_at THEN 'issued'
        ELSE 'accruing'
      END,
      updated_at = now()
  WHERE vendor_id = p_vendor_id
    AND status <> 'paid'
    AND period_start <> p_period_start;

  INSERT INTO public.vendor_commission_statements (
    vendor_id, period_start, period_end, order_count, food_subtotal_pesewas,
    commission_bps, amount_due_pesewas, status, issued_at, due_at, grace_until
  )
  VALUES (
    p_vendor_id, p_period_start, p_period_end, p_order_count, p_food_subtotal_pesewas,
    800, p_amount_due_pesewas,
    CASE
      WHEN now() >= p_grace_until AND p_amount_due_pesewas > 0 THEN 'overdue'
      WHEN now() >= p_due_at THEN 'grace'
      WHEN now() >= p_issued_at THEN 'issued'
      ELSE 'accruing'
    END,
    p_issued_at, p_due_at, p_grace_until
  )
  ON CONFLICT (vendor_id, period_start) DO UPDATE SET
    period_end = EXCLUDED.period_end,
    order_count = EXCLUDED.order_count,
    food_subtotal_pesewas = EXCLUDED.food_subtotal_pesewas,
    amount_due_pesewas = EXCLUDED.amount_due_pesewas,
    status = CASE
      WHEN vendor_commission_statements.status = 'paid' THEN 'paid'
      WHEN now() >= EXCLUDED.grace_until AND EXCLUDED.amount_due_pesewas > 0 THEN 'overdue'
      WHEN now() >= EXCLUDED.due_at THEN 'grace'
      WHEN now() >= EXCLUDED.issued_at THEN 'issued'
      ELSE 'accruing'
    END,
    issued_at = EXCLUDED.issued_at,
    due_at = EXCLUDED.due_at,
    grace_until = EXCLUDED.grace_until,
    updated_at = now()
  RETURNING * INTO result;

  mapped_settlement_status := CASE result.status
    WHEN 'overdue' THEN 'paused'
    ELSE result.status
  END;

  INSERT INTO public.vendor_settlements (vendor_id, status, note, pause_reason, updated_at)
  VALUES (
    p_vendor_id,
    mapped_settlement_status,
    CASE result.status
      WHEN 'overdue' THEN 'Weekly commission is overdue.'
      WHEN 'paid' THEN 'Weekly commission paid through KoraPay.'
      ELSE 'Weekly commission statement ' || result.status || '.'
    END,
    CASE WHEN result.status = 'overdue' THEN 'unpaid_commission' ELSE 'none' END,
    now()
  )
  ON CONFLICT (vendor_id) DO UPDATE SET
    status = CASE
      WHEN vendor_settlements.pause_reason = 'admin' THEN vendor_settlements.status
      WHEN EXISTS (
        SELECT 1 FROM public.vendor_commission_statements
        WHERE vendor_id = p_vendor_id AND status = 'overdue' AND amount_due_pesewas > 0
      ) THEN 'paused'
      ELSE EXCLUDED.status
    END,
    note = CASE
      WHEN vendor_settlements.pause_reason = 'admin' THEN vendor_settlements.note
      WHEN EXISTS (
        SELECT 1 FROM public.vendor_commission_statements
        WHERE vendor_id = p_vendor_id AND status = 'overdue' AND amount_due_pesewas > 0
      ) THEN 'Weekly commission is overdue.'
      ELSE EXCLUDED.note
    END,
    pause_reason = CASE
      WHEN vendor_settlements.pause_reason = 'admin' THEN 'admin'
      WHEN EXISTS (
        SELECT 1 FROM public.vendor_commission_statements
        WHERE vendor_id = p_vendor_id AND status = 'overdue' AND amount_due_pesewas > 0
      ) THEN 'unpaid_commission'
      ELSE EXCLUDED.pause_reason
    END,
    updated_at = now();

  IF EXISTS (
    SELECT 1 FROM public.vendor_commission_statements
    WHERE vendor_id = p_vendor_id AND status = 'overdue' AND amount_due_pesewas > 0
  ) THEN
    UPDATE public.vendors
    SET billing_status = 'paused',
        billing_pause_reason = 'unpaid_commission'
    WHERE id = p_vendor_id
      AND billing_status = 'active'
      AND billing_pause_reason = 'none';
  END IF;

  RETURN to_jsonb(result);
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_create_korapay_payment_intent(
  p_reference text,
  p_account_id uuid,
  p_purpose text,
  p_amount_pesewas integer,
  p_vendor_id text DEFAULT NULL,
  p_period_start date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  courier public.couriers;
  statement public.vendor_commission_statements;
  required_bond integer;
  pending_credit integer;
  result public.korapay_payment_intents;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF length(coalesce(p_reference, '')) < 8 OR p_amount_pesewas <= 0 THEN
    RAISE EXCEPTION 'Invalid payment amount or reference';
  END IF;
  IF p_purpose NOT IN ('vendor_commission', 'courier_bond', 'courier_credit_topup') THEN
    RAISE EXCEPTION 'Unsupported payment purpose';
  END IF;

  UPDATE public.korapay_payment_intents
  SET status = 'failed', completed_at = now(), updated_at = now()
  WHERE account_id = p_account_id
    AND status = 'pending'
    AND checkout_url = ''
    AND created_at < now() - interval '10 minutes';

  IF p_purpose = 'vendor_commission' THEN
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
    reference, account_id, purpose, vendor_id, period_start, amount_pesewas
  )
  VALUES (p_reference, p_account_id, p_purpose, p_vendor_id, p_period_start, p_amount_pesewas)
  RETURNING * INTO result;

  IF p_purpose = 'vendor_commission' THEN
    UPDATE public.vendor_commission_statements
    SET payment_reference = p_reference, updated_at = now()
    WHERE id = statement.id;
  END IF;

  RETURN to_jsonb(result);
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_set_korapay_checkout_url(
  p_reference text,
  p_checkout_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  UPDATE public.korapay_payment_intents
  SET checkout_url = p_checkout_url, updated_at = now()
  WHERE reference = p_reference AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending payment intent not found'; END IF;
END;
$$;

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
  required_bond integer;
  next_balance integer;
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
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'status', 'succeeded');
  END IF;
  IF payment.status = 'failed' THEN
    RETURN jsonb_build_object('ok', true, 'duplicate', true, 'status', 'failed');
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
    RETURN jsonb_build_object('ok', true, 'duplicate', false, 'status', 'failed');
  END IF;

  IF p_event <> 'charge.success' OR p_data_status <> 'success' THEN
    RAISE EXCEPTION 'Unsupported KoraPay payment event';
  END IF;
  IF p_currency <> 'GHS' OR p_amount_pesewas <> payment.amount_pesewas THEN
    RAISE EXCEPTION 'KoraPay amount or currency does not match payment intent';
  END IF;

  IF payment.purpose IN ('courier_credit_topup', 'courier_bond') THEN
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

  RETURN jsonb_build_object('ok', true, 'duplicate', false, 'status', 'succeeded');
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_get_courier_credit_wallet(p_account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  courier public.couriers;
  entries jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO courier FROM public.couriers WHERE account_id = p_account_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('balancePesewas', 0, 'entries', '[]'::jsonb);
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(entry) ORDER BY entry.created_at DESC), '[]'::jsonb)
  INTO entries
  FROM (
    SELECT id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason, created_at
    FROM public.courier_credit_ledger
    WHERE courier_id = courier.id
    ORDER BY created_at DESC
    LIMIT 100
  ) AS entry;
  RETURN jsonb_build_object(
    'balancePesewas', courier.credit_balance_pesewas,
    'entries', entries
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_get_courier_bond_ledger(p_account_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  entries jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(entry) ORDER BY entry.created_at DESC), '[]'::jsonb)
  INTO entries
  FROM (
    SELECT ledger.id, ledger.kind, ledger.amount_pesewas, ledger.balance_after_pesewas,
           ledger.reference, ledger.note, ledger.created_at
    FROM public.courier_bond_ledger AS ledger
    JOIN public.couriers AS courier ON courier.id = ledger.courier_id
    WHERE courier.account_id = p_account_id
    ORDER BY ledger.created_at DESC
    LIMIT 100
  ) AS entry;
  RETURN entries;
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_get_vendor_commission_statement(
  p_vendor_id text,
  p_period_start date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  result public.vendor_commission_statements;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO result
  FROM public.vendor_commission_statements
  WHERE vendor_id = p_vendor_id AND period_start = p_period_start;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN to_jsonb(result);
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_get_vendor_open_commission_statement(
  p_vendor_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  result public.vendor_commission_statements;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO result
  FROM public.vendor_commission_statements
  WHERE vendor_id = p_vendor_id
    AND status <> 'paid'
    AND amount_due_pesewas > 0
  ORDER BY period_start
  LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN to_jsonb(result);
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_get_korapay_payment_status(
  p_account_id uuid,
  p_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  result public.korapay_payment_intents;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  SELECT * INTO result
  FROM public.korapay_payment_intents
  WHERE account_id = p_account_id AND reference = p_reference;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'reference', result.reference,
    'purpose', result.purpose,
    'amount_pesewas', result.amount_pesewas,
    'status', result.status,
    'checkout_url', result.checkout_url,
    'created_at', result.created_at,
    'completed_at', result.completed_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.chopgate_set_vendor_settlement_status(
  p_vendor_id text,
  p_status text,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  result public.vendor_settlements;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_status NOT IN ('accruing', 'issued', 'paid', 'grace', 'paused') THEN
    RAISE EXCEPTION 'Unsupported vendor settlement status';
  END IF;

  INSERT INTO public.vendor_settlements (vendor_id, status, note, pause_reason, updated_at)
  VALUES (
    p_vendor_id,
    p_status,
    coalesce(nullif(trim(p_note), ''), 'Updated by coordinator.'),
    CASE WHEN p_status = 'paused' THEN 'admin' ELSE 'none' END,
    now()
  )
  ON CONFLICT (vendor_id) DO UPDATE SET
    status = EXCLUDED.status,
    note = EXCLUDED.note,
    pause_reason = EXCLUDED.pause_reason,
    updated_at = now()
  RETURNING * INTO result;

  UPDATE public.vendors
  SET billing_status = CASE WHEN p_status = 'paused' THEN 'paused' ELSE 'active' END,
      billing_pause_reason = CASE WHEN p_status = 'paused' THEN 'admin' ELSE 'none' END
  WHERE id = p_vendor_id;

  RETURN to_jsonb(result);
END;
$$;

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
  next_balance integer;
  new_updated_at timestamptz;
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
    SELECT credit_balance_pesewas INTO next_balance FROM public.couriers
    WHERE account_id = p_courier_account_id;
    RETURN jsonb_build_object('alreadyDelivered', true, 'balancePesewas', coalesce(next_balance, 0));
  END IF;
  IF stored_order.updated_at <> p_expected_updated_at THEN
    RAISE EXCEPTION 'This order was updated elsewhere. Refresh the page and try again.';
  END IF;

  SELECT * INTO courier FROM public.couriers
  WHERE account_id = p_courier_account_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Courier Credit wallet is not registered'; END IF;
  IF courier.credit_balance_pesewas < p_charge_pesewas THEN
    RAISE EXCEPTION 'Insufficient Courier Credit. Top up before completing this delivery.';
  END IF;
  next_balance := courier.credit_balance_pesewas - p_charge_pesewas;
  new_updated_at := (p_order_data->>'updatedAt')::timestamptz;

  UPDATE public.couriers
  SET credit_balance_pesewas = next_balance, updated_at = now()
  WHERE id = courier.id;
  INSERT INTO public.courier_credit_ledger (
    courier_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason
  )
  VALUES (
    courier.id, 'delivery_settle', -p_charge_pesewas, next_balance,
    'delivery:' || p_order_id, 'GH¢1.50 service charge for completed delivery'
  );
  UPDATE public.chopgate_live_orders
  SET status = 'delivered',
      order_data = p_order_data,
      updated_at = new_updated_at
  WHERE id = p_order_id;

  RETURN jsonb_build_object('alreadyDelivered', false, 'balancePesewas', next_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.chopgate_upsert_vendor_commission_statement(text, date, date, integer, integer, integer, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_create_korapay_payment_intent(text, uuid, text, integer, text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_set_korapay_checkout_url(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_process_korapay_webhook(text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_get_courier_credit_wallet(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_get_courier_bond_ledger(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_get_vendor_commission_statement(text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_get_vendor_open_commission_statement(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_get_korapay_payment_status(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_set_vendor_settlement_status(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chopgate_settle_courier_delivery_charge(text, timestamptz, jsonb, uuid, integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.chopgate_upsert_vendor_commission_statement(text, date, date, integer, integer, integer, timestamptz, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_create_korapay_payment_intent(text, uuid, text, integer, text, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_set_korapay_checkout_url(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_process_korapay_webhook(text, text, text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_get_courier_credit_wallet(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_get_courier_bond_ledger(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_get_vendor_commission_statement(text, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_get_vendor_open_commission_statement(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_get_korapay_payment_status(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_set_vendor_settlement_status(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.chopgate_settle_courier_delivery_charge(text, timestamptz, jsonb, uuid, integer) TO service_role;

COMMIT;
