-- ============================================================================
-- Chopify Upgrade v7: Blue Gate Fee KoraPay Prepayment, Custom Quotes,
-- SLA Escalation, Promo Codes, Referrals & Morning Lunch Reminders
-- (Idempotent Supabase SQL Migration)
--
-- Safe to run repeatedly in the Supabase SQL Editor.
-- ============================================================================

-- 1. Extend public.korapay_payment_intents to support 'blue_gate_fee'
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
  END IF;
END $$;

-- 2. Extend public.blue_gate_pickups with optional KoraPay fee tracking and pickup proof photo
DO $$
BEGIN
  IF to_regclass('public.blue_gate_pickups') IS NOT NULL THEN
    ALTER TABLE public.blue_gate_pickups
      ADD COLUMN IF NOT EXISTS fee_payment_mode text NOT NULL DEFAULT 'cash_on_delivery',
      ADD COLUMN IF NOT EXISTS fee_payment_status text NOT NULL DEFAULT 'unpaid',
      ADD COLUMN IF NOT EXISTS fee_payment_reference text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS pickup_proof_photo_url text,
      ADD COLUMN IF NOT EXISTS pickup_proof_uploaded_at timestamptz;
  END IF;
END $$;

-- 3. Note: Promo codes, saved delivery offices, referral credits, custom quotes,
--    vendor SLA escalations, and morning lunch reminder state persist inside
--    ops_state_snapshots (key = 'primary') and chopgate_live_orders.data JSONB,
--    requiring no destructive column migrations.
