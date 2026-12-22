-- ============================================================================
-- Chopify Upgrade v6: Custom Orders, KoraPay Courier Tips, Blue Gate Outside
-- Pickups (GH¢7.00 flat), Vendor Simple Mode Survey, and Payment Screenshots
-- (Idempotent Supabase SQL Migration)
--
-- Safe to run repeatedly in the Supabase SQL Editor.
-- ============================================================================

-- 1. Extend public.korapay_payment_intents to support 'courier_tip'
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
        purpose IN (
          'vendor_commission',
          'courier_bond',
          'courier_credit_topup',
          'customer_order',
          'courier_tip'
        )
      );

    ALTER TABLE public.korapay_payment_intents
      ADD CONSTRAINT korapay_payment_intents_scope_check
      CHECK (
        (purpose = 'vendor_commission' AND vendor_id IS NOT NULL AND period_start IS NOT NULL AND order_id IS NULL)
        OR (purpose IN ('customer_order', 'courier_tip') AND order_id IS NOT NULL AND period_start IS NULL)
        OR (purpose IN ('courier_bond', 'courier_credit_topup') AND vendor_id IS NULL AND period_start IS NULL AND order_id IS NULL)
      );
  END IF;
END $$;

-- 2. Courier tips ledger (service_role managed; KoraPay auto-disbursed)
CREATE TABLE IF NOT EXISTS public.courier_tips (
  id text PRIMARY KEY,
  order_id text NOT NULL,
  order_number text NOT NULL,
  customer_account_id text NOT NULL,
  courier_account_id text NOT NULL,
  courier_name text NOT NULL DEFAULT '',
  courier_phone text NOT NULL DEFAULT '',
  courier_network text NOT NULL DEFAULT 'mtn',
  amount_pesewas integer NOT NULL CHECK (amount_pesewas >= 100 AND amount_pesewas <= 50000),
  korapay_reference text NOT NULL UNIQUE,
  payout_reference text NOT NULL DEFAULT '',
  provider_reference text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending_payment' CHECK (
    status IN ('pending_payment', 'paid_pending_payout', 'disbursed', 'failed')
  ),
  failure_reason text NOT NULL DEFAULT '',
  paid_at timestamptz,
  disbursed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS courier_tips_order_id_idx ON public.courier_tips (order_id);
CREATE INDEX IF NOT EXISTS courier_tips_courier_idx ON public.courier_tips (courier_account_id);
ALTER TABLE public.courier_tips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages courier_tips" ON public.courier_tips;
CREATE POLICY "Service role manages courier_tips"
  ON public.courier_tips
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- 3. Blue Gate outside-vendor courier pickups (GH¢7.00 = 700 pesewas flat fee)
CREATE TABLE IF NOT EXISTS public.blue_gate_pickups (
  id text PRIMARY KEY,
  booking_number text NOT NULL UNIQUE,
  customer_account_id text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  outside_vendor_name text NOT NULL DEFAULT '',
  outside_rider_name text NOT NULL,
  outside_rider_phone text NOT NULL,
  item_description text NOT NULL,
  item_cost_pesewas integer NOT NULL DEFAULT 0 CHECK (item_cost_pesewas >= 0),
  item_payment_status text NOT NULL DEFAULT 'prepaid' CHECK (
    item_payment_status IN ('prepaid', 'cod_paid_by_courier', 'pay_on_arrival')
  ),
  pickup_gate text NOT NULL DEFAULT 'Blue Gate',
  delivery_destination text NOT NULL,
  delivery_fee_pesewas integer NOT NULL DEFAULT 700 CHECK (delivery_fee_pesewas = 700),
  handover_code text NOT NULL,
  assigned_courier_id text,
  assigned_courier_name text,
  assigned_courier_phone text,
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'accepted', 'picked_up', 'delivered', 'cancelled')
  ),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS blue_gate_pickups_customer_idx ON public.blue_gate_pickups (customer_account_id);
CREATE INDEX IF NOT EXISTS blue_gate_pickups_status_idx ON public.blue_gate_pickups (status);
ALTER TABLE public.blue_gate_pickups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages blue_gate_pickups" ON public.blue_gate_pickups;
CREATE POLICY "Service role manages blue_gate_pickups"
  ON public.blue_gate_pickups
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- 4. Note: chopgate_live_orders stores JSONB `data` payloads, so custom order flags
--    (isCustomOrder, customOrderBudgetPesewas), paymentScreenshotUrl, and
--    paymentScreenshotUploadedAt persist automatically without altering table columns.
--    Vendor tech-comfort survey fields (techExperienceScore, dashboardMode,
--    techSurveyCompletedAt) persist inside vendorProfile on auth accounts.
