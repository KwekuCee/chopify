-- ============================================================================
-- Chopify Upgrade v6: WATI Contact Sync, Dual SMS+WhatsApp Notifications &
-- "You have been Chopified!" Delivery Email Log (Idempotent Supabase Migration)
--
-- Covers:
--   1. public.portal_accounts: add wati_contact_synced_at timestamptz
--   2. public.preview_orders: add chopified_email_sent_at timestamptz
--   3. public.notification_delivery_logs: durable audit trail for SMS,
--      WATI WhatsApp, and Resend email alerts (no OTP codes or secrets stored)
--      with strict RLS (service_role manages writes; users read own records)
--
-- Safe to run repeatedly in the Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Track WATI contact registration on portal accounts
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.portal_accounts') IS NOT NULL THEN
    ALTER TABLE public.portal_accounts
      ADD COLUMN IF NOT EXISTS wati_contact_synced_at timestamptz;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Track "You have been Chopified!" congratulatory delivery email on orders
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.preview_orders') IS NOT NULL THEN
    ALTER TABLE public.preview_orders
      ADD COLUMN IF NOT EXISTS chopified_email_sent_at timestamptz;
  END IF;
END $$;

-- Note: public.chopgate_live_orders stores order_data JSONB, so
-- `chopifiedEmailSentAt` persists automatically without altering live_orders.

-- ----------------------------------------------------------------------------
-- 3. Notification delivery audit table (SMS + WATI WhatsApp + Resend email)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NULL,
  order_id text NULL,
  order_number text NOT NULL DEFAULT '',
  event_type text NOT NULL CHECK (
    event_type IN (
      'otp',
      'order_cooking',
      'order_ready',
      'order_picked_up',
      'order_at_gate',
      'order_delivered',
      'order_chopified_email',
      'wati_contact_sync',
      'courier_alert',
      'admin_test'
    )
  ),
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  recipient_masked text NOT NULL DEFAULT '',
  delivered boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT '',
  provider_message_id text NOT NULL DEFAULT '',
  error_summary text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notification_delivery_logs_order_id_idx
  ON public.notification_delivery_logs (order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notification_delivery_logs_account_id_idx
  ON public.notification_delivery_logs (account_id, created_at DESC)
  WHERE account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notification_delivery_logs_event_created_idx
  ON public.notification_delivery_logs (event_type, created_at DESC);

ALTER TABLE public.notification_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages notification logs" ON public.notification_delivery_logs;
CREATE POLICY "Service role manages notification logs"
  ON public.notification_delivery_logs
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "Users can read their own notification logs" ON public.notification_delivery_logs;
CREATE POLICY "Users can read their own notification logs"
  ON public.notification_delivery_logs
  FOR SELECT
  USING (auth.uid() IS NOT NULL AND account_id = auth.uid());
