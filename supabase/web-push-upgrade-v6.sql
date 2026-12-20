-- ============================================================================
-- Chopify Upgrade v6: Web Push Subscriptions & Notification Delivery Logs
-- Replaces WATI WhatsApp with zero-cost, browser-native Web Push notifications
-- alongside mNotify SMS and Resend Email ("You have been Chopified!" receipt).
-- Safe & idempotent — run once in your Supabase SQL Editor.
-- ============================================================================

-- 1. Track Chopified congratulatory delivery email on preview orders
--    (Live orders store chopifiedEmailSentAt inside order_data JSONB automatically.)
ALTER TABLE IF EXISTS public.preview_orders
  ADD COLUMN IF NOT EXISTS chopified_email_sent_at timestamptz;

-- 2. Web Push device subscriptions bound to authenticated portal accounts
CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('customer', 'vendor', 'courier', 'admin')),
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_sent_at timestamptz
);

DROP POLICY IF EXISTS "users_manage_own_web_push_subscriptions"
  ON public.web_push_subscriptions;

-- If an earlier migration created web_push_subscriptions.account_id as uuid,
-- convert it to text so non-UUID IDs like 'admin' are supported.
DO $$
DECLARE
  v_fk_name text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'web_push_subscriptions'
      AND column_name = 'account_id'
      AND data_type = 'uuid'
  ) THEN
    FOR v_fk_name IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a
        ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.conrelid = 'public.web_push_subscriptions'::regclass
        AND c.contype = 'f'
        AND a.attname = 'account_id'
    LOOP
      EXECUTE format('ALTER TABLE public.web_push_subscriptions DROP CONSTRAINT %I', v_fk_name);
    END LOOP;

    ALTER TABLE public.web_push_subscriptions
      ALTER COLUMN account_id TYPE text USING account_id::text;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS web_push_subscriptions_account_idx
  ON public.web_push_subscriptions (account_id);

CREATE INDEX IF NOT EXISTS web_push_subscriptions_role_idx
  ON public.web_push_subscriptions (role);

ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_full_access_web_push_subscriptions"
  ON public.web_push_subscriptions;
CREATE POLICY "service_role_full_access_web_push_subscriptions"
  ON public.web_push_subscriptions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "users_manage_own_web_push_subscriptions"
  ON public.web_push_subscriptions
  FOR ALL
  TO authenticated
  USING (account_id::text = auth.uid()::text)
  WITH CHECK (account_id::text = auth.uid()::text);

-- 3. Notification delivery audit table (mNotify SMS, Web Push, Resend Email)
CREATE TABLE IF NOT EXISTS public.notification_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text,
  order_id text,
  order_number text,
  event_type text NOT NULL CHECK (
    event_type IN (
      'otp_sent',
      'order_cooking',
      'order_ready',
      'order_picked_up',
      'order_at_gate',
      'order_delivered',
      'chopified_email',
      'vendor_new_order',
      'courier_dispatch',
      'admin_test'
    )
  ),
  channel text NOT NULL CHECK (channel IN ('sms', 'web_push', 'email', 'whatsapp')),
  recipient_masked text NOT NULL,
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'preview')),
  provider_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- If an older WATI migration already created notification_delivery_logs,
-- update its channel CHECK constraint to allow 'web_push' while preserving past rows.
DO $$
DECLARE
  v_chk_name text;
BEGIN
  FOR v_chk_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.notification_delivery_logs'::regclass
      AND c.contype = 'c'
      AND a.attname = 'channel'
  LOOP
    EXECUTE format('ALTER TABLE public.notification_delivery_logs DROP CONSTRAINT %I', v_chk_name);
  END LOOP;

  ALTER TABLE public.notification_delivery_logs
    ADD CONSTRAINT notification_delivery_logs_channel_check
    CHECK (channel IN ('sms', 'web_push', 'email', 'whatsapp'));
END $$;

CREATE INDEX IF NOT EXISTS notification_delivery_logs_account_idx
  ON public.notification_delivery_logs (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notification_delivery_logs_order_idx
  ON public.notification_delivery_logs (order_id, created_at DESC);

ALTER TABLE public.notification_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_full_access_notification_logs"
  ON public.notification_delivery_logs;
CREATE POLICY "service_role_full_access_notification_logs"
  ON public.notification_delivery_logs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "users_read_own_notification_logs"
  ON public.notification_delivery_logs;
CREATE POLICY "users_read_own_notification_logs"
  ON public.notification_delivery_logs
  FOR SELECT
  TO authenticated
  USING (account_id::text = auth.uid()::text);
