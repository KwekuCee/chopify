-- Chopify v11 Upgrade: Signed-in Device Sessions & Email Password Reset Tokens
-- Run this SQL once in your Supabase Dashboard -> SQL Editor.
-- Safe to run multiple times (idempotent).

-- 1. Signed-in device sessions table (tracks every device/browser per account)
CREATE TABLE IF NOT EXISTS public.portal_device_sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('customer', 'vendor', 'courier')),
  device_name text NOT NULL DEFAULT 'Web browser',
  device_type text NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('mobile', 'tablet', 'desktop')),
  browser text NOT NULL DEFAULT 'Browser',
  os text NOT NULL DEFAULT 'Web',
  location_label text NOT NULL DEFAULT 'Web session',
  ip_hint text NOT NULL DEFAULT '',
  signed_in_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_portal_device_sessions_account_active
  ON public.portal_device_sessions (account_id, revoked_at, last_active_at DESC);

ALTER TABLE public.portal_device_sessions ENABLE ROW LEVEL SECURITY;

-- Server-only access via SUPABASE_SERVICE_ROLE_KEY (deny direct anon/authenticated reads)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'portal_device_sessions'
      AND policyname = 'portal_device_sessions_service_role_only'
  ) THEN
    CREATE POLICY portal_device_sessions_service_role_only
      ON public.portal_device_sessions
      FOR ALL
      USING (false)
      WITH CHECK (false);
  END IF;
END $$;

-- 2. Single-use password reset tokens (stores SHA-256 hash only, never raw tokens)
CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.portal_accounts(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_account
  ON public.password_reset_tokens (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_hash
  ON public.password_reset_tokens (token_hash);

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'password_reset_tokens'
      AND policyname = 'password_reset_tokens_service_role_only'
  ) THEN
    CREATE POLICY password_reset_tokens_service_role_only
      ON public.password_reset_tokens
      FOR ALL
      USING (false)
      WITH CHECK (false);
  END IF;
END $$;
