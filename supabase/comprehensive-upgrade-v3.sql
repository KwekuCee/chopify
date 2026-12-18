-- ============================================================================
-- Chopify Comprehensive Upgrade v3 (Idempotent Supabase SQL Migration)
-- Covers:
--   1. Admin Hard Order Deletion (ON DELETE CASCADE + admin_hard_delete_order RPC)
--   2. Account Deletion Workflow (account_deletion_requests + admin_review_account_deletion RPC)
--   3. Multi-Department Support Ticketing (support_tickets upgrade + RLS + department routing)
--   4. Courier Bond & Working Credit Wallet Unification (admin_credit_courier_bond_to_wallet RPC + backfill)
--
-- Safe to run repeatedly in Supabase SQL Editor. Guards optional/legacy tables via to_regclass().
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Ensure audit table exists for system / RPC logging
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id text,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 1. ADMIN HARD ORDER DELETION (CASCADE FKs + ATOMIC RPC)
-- ============================================================================
DO $$
DECLARE
  v_constraint_name text;
BEGIN
  -- order_items -> orders (ON DELETE CASCADE)
  IF to_regclass('public.orders') IS NOT NULL AND to_regclass('public.order_items') IS NOT NULL THEN
    SELECT tc.constraint_name INTO v_constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'order_items'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'order_id'
    LIMIT 1;
    IF v_constraint_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.order_items DROP CONSTRAINT %I', v_constraint_name);
    END IF;
    ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_order_id_fkey;
    ALTER TABLE public.order_items
      ADD CONSTRAINT order_items_order_id_fkey
      FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
  END IF;

  -- order_status_history -> orders (ON DELETE CASCADE)
  IF to_regclass('public.orders') IS NOT NULL AND to_regclass('public.order_status_history') IS NOT NULL THEN
    SELECT tc.constraint_name INTO v_constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'order_status_history'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'order_id'
    LIMIT 1;
    IF v_constraint_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.order_status_history DROP CONSTRAINT %I', v_constraint_name);
    END IF;
    ALTER TABLE public.order_status_history DROP CONSTRAINT IF EXISTS order_status_history_order_id_fkey;
    ALTER TABLE public.order_status_history
      ADD CONSTRAINT order_status_history_order_id_fkey
      FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
  END IF;

  -- order_ratings -> orders (ON DELETE CASCADE)
  IF to_regclass('public.orders') IS NOT NULL AND to_regclass('public.order_ratings') IS NOT NULL THEN
    SELECT tc.constraint_name INTO v_constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'order_ratings'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'order_id'
    LIMIT 1;
    IF v_constraint_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.order_ratings DROP CONSTRAINT %I', v_constraint_name);
    END IF;
    ALTER TABLE public.order_ratings DROP CONSTRAINT IF EXISTS order_ratings_order_id_fkey;
    ALTER TABLE public.order_ratings
      ADD CONSTRAINT order_ratings_order_id_fkey
      FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
  END IF;

  -- support_tickets -> orders (ON DELETE SET NULL so tickets remain intact if order is wiped)
  IF to_regclass('public.orders') IS NOT NULL AND to_regclass('public.support_tickets') IS NOT NULL THEN
    ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS order_id uuid;
    UPDATE public.support_tickets st
    SET order_id = NULL
    WHERE st.order_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = st.order_id);

    SELECT tc.constraint_name INTO v_constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'support_tickets'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'order_id'
    LIMIT 1;
    IF v_constraint_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.support_tickets DROP CONSTRAINT %I', v_constraint_name);
    END IF;
    ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS support_tickets_order_id_fkey;
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_order_id_fkey
      FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;
  END IF;

  IF to_regclass('public.portal_accounts') IS NOT NULL THEN
    ALTER TABLE public.portal_accounts ADD COLUMN IF NOT EXISTS auth_user_id uuid;
  END IF;

  IF to_regclass('public.vendors') IS NOT NULL THEN
    ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.is_ops_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN true;
  END IF;

  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF to_regclass('public.portal_accounts') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.portal_accounts pa
      WHERE (pa.auth_user_id = v_uid OR pa.id = v_uid)
        AND pa.role = 'admin'
    ) INTO v_is_admin;
    IF v_is_admin THEN
      RETURN true;
    END IF;
  END IF;

  IF to_regclass('public.user_roles') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = v_uid
        AND ur.role = 'admin'
    ) INTO v_is_admin;
    IF v_is_admin THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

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

  IF to_regclass('public.ops_audit_log') IS NOT NULL THEN
    INSERT INTO public.ops_audit_log (id, actor, order_number, event, reason, created_at)
    VALUES (
      'aud-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
      'Admin',
      v_ref,
      'Order permanently deleted',
      format('Admin permanently wiped order %s from active storage.', v_ref),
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

-- ============================================================================
-- 2. ACCOUNT DELETION WORKFLOW (account_deletion_requests + admin review RPC)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text NOT NULL,
  user_id uuid,
  role text NOT NULL CHECK (role IN ('customer', 'vendor', 'courier')),
  user_full_name text NOT NULL,
  user_phone text NOT NULL DEFAULT '',
  user_email text NOT NULL DEFAULT '',
  registered_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_notes text NOT NULL DEFAULT '',
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Upgrade pre-existing account_deletion_requests rows/columns cleanly if table already existed
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.account_deletion_requests') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.account_deletion_requests'::regclass
        AND contype = 'c'
    LOOP
      EXECUTE format('ALTER TABLE public.account_deletion_requests DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;
  END IF;
END $$;

ALTER TABLE public.account_deletion_requests ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS account_id text;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'customer';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_full_name text NOT NULL DEFAULT 'Chopify User';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_phone text NOT NULL DEFAULT '';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_email text NOT NULL DEFAULT '';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS registered_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT '';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS admin_notes text NOT NULL DEFAULT '';
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS reviewed_by text;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.account_deletion_requests
SET
  account_id = COALESCE(NULLIF(account_id, ''), user_id::text, id::text),
  role = CASE
    WHEN role IN ('customer', 'vendor', 'courier') THEN role
    ELSE 'customer'
  END,
  status = CASE
    WHEN status IN ('pending', 'approved', 'rejected') THEN status
    WHEN status = 'completed' THEN 'approved'
    ELSE 'pending'
  END
WHERE account_id IS NULL
   OR account_id = ''
   OR role NOT IN ('customer', 'vendor', 'courier')
   OR status NOT IN ('pending', 'approved', 'rejected');

ALTER TABLE public.account_deletion_requests ALTER COLUMN account_id SET NOT NULL;
ALTER TABLE public.account_deletion_requests ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE public.account_deletion_requests
  ADD CONSTRAINT account_deletion_requests_role_check
  CHECK (role IN ('customer', 'vendor', 'courier'));
ALTER TABLE public.account_deletion_requests
  ADD CONSTRAINT account_deletion_requests_status_check
  CHECK (status IN ('pending', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_status
  ON public.account_deletion_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_account
  ON public.account_deletion_requests (account_id, created_at DESC);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deletion_requests_select_own_or_admin" ON public.account_deletion_requests;
CREATE POLICY "deletion_requests_select_own_or_admin"
  ON public.account_deletion_requests
  FOR SELECT
  USING (
    public.is_ops_admin()
    OR account_id::text = auth.uid()::text
    OR user_id = auth.uid()
  );

DROP POLICY IF EXISTS "deletion_requests_insert_own" ON public.account_deletion_requests;
CREATE POLICY "deletion_requests_insert_own"
  ON public.account_deletion_requests
  FOR INSERT
  WITH CHECK (
    auth.role() = 'service_role'
    OR (user_id = auth.uid() AND role IN ('customer', 'vendor', 'courier'))
  );

DROP POLICY IF EXISTS "deletion_requests_admin_update" ON public.account_deletion_requests;
CREATE POLICY "deletion_requests_admin_update"
  ON public.account_deletion_requests
  FOR UPDATE
  USING (public.is_ops_admin())
  WITH CHECK (public.is_ops_admin());

CREATE OR REPLACE FUNCTION public.admin_review_account_deletion(
  p_request_id uuid,
  p_decision text,
  p_admin_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.account_deletion_requests%ROWTYPE;
  v_scrub_phone text;
BEGIN
  IF NOT public.is_ops_admin() THEN
    RAISE EXCEPTION 'Only an authorized Chopify Admin can review account deletion requests.';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid account deletion decision: %', p_decision;
  END IF;

  SELECT * INTO v_req
  FROM public.account_deletion_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account deletion request % not found.', p_request_id;
  END IF;

  UPDATE public.account_deletion_requests
  SET
    status = p_decision,
    admin_notes = COALESCE(p_admin_notes, ''),
    reviewed_by = COALESCE(auth.uid()::text, 'admin'),
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_request_id;

  IF p_decision = 'approved' THEN
    v_scrub_phone := 'DEL_' || substr(replace(v_req.account_id, '-', ''), 1, 10);

    IF to_regclass('public.portal_accounts') IS NOT NULL THEN
      UPDATE public.portal_accounts
      SET
        full_name = 'Deleted Account',
        full_name_locked = true,
        phone = v_scrub_phone,
        email = '',
        password_hash = NULL,
        password_set = false,
        onboarding_status = 'temporary',
        updated_at = now()
      WHERE id::text = v_req.account_id
         OR (v_req.user_id IS NOT NULL AND auth_user_id = v_req.user_id);
    END IF;

    IF to_regclass('public.couriers') IS NOT NULL THEN
      UPDATE public.couriers
      SET
        status = 'suspended',
        full_name = 'Deleted Account',
        phone = v_scrub_phone,
        email = '',
        updated_at = now()
      WHERE account_id::text = v_req.account_id
         OR id::text = v_req.account_id;
    END IF;

    IF to_regclass('public.vendors') IS NOT NULL THEN
      UPDATE public.vendors
      SET
        is_open = false,
        billing_status = 'paused',
        updated_at = now()
      WHERE id::text = v_req.account_id;
    END IF;

    IF to_regclass('public.profiles') IS NOT NULL AND v_req.user_id IS NOT NULL THEN
      BEGIN
        UPDATE public.profiles
        SET
          full_name = 'Deleted Account',
          phone = v_scrub_phone,
          updated_at = now()
        WHERE id = v_req.user_id;
      EXCEPTION WHEN undefined_column THEN
        NULL;
      END;
    END IF;
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    COALESCE(auth.uid()::text, 'service_role'),
    'review_account_deletion_' || p_decision,
    'account',
    v_req.account_id,
    jsonb_build_object(
      'request_id', p_request_id,
      'role', v_req.role,
      'decision', p_decision,
      'admin_notes', COALESCE(p_admin_notes, '')
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'decision', p_decision,
    'account_id', v_req.account_id
  );
END;
$$;

-- ============================================================================
-- 3. MULTI-DEPARTMENT SUPPORT TICKETING (support_tickets UPGRADE + RLS)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text UNIQUE,
  account_id text,
  user_id uuid,
  sender_role text NOT NULL DEFAULT 'customer',
  sender_name text NOT NULL DEFAULT 'Chopify User',
  sender_phone text NOT NULL DEFAULT '',
  sender_email text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'general',
  target_inbox text NOT NULL DEFAULT 'support@chopify.shop',
  order_id uuid,
  order_number text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  message text NOT NULL DEFAULT '',
  photo_url text,
  status text NOT NULL DEFAULT 'open',
  admin_notes text NOT NULL DEFAULT '',
  resend_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Upgrade pre-existing support_tickets rows/columns cleanly if table already existed
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.support_tickets') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.support_tickets'::regclass
        AND contype = 'c'
    LOOP
      EXECUTE format('ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;
  END IF;
END $$;

ALTER TABLE public.support_tickets ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS ticket_number text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS account_id text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS sender_role text NOT NULL DEFAULT 'customer';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS sender_name text NOT NULL DEFAULT 'Chopify User';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS sender_phone text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS sender_email text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS target_inbox text NOT NULL DEFAULT 'support@chopify.shop';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS order_id uuid;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS order_number text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS subject text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS photo_url text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS admin_notes text NOT NULL DEFAULT '';
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS resend_message_id text;
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.support_tickets ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.support_tickets ALTER COLUMN description SET DEFAULT '';
ALTER TABLE public.support_tickets ALTER COLUMN category SET DEFAULT 'general';
ALTER TABLE public.support_tickets ALTER COLUMN status SET DEFAULT 'open';
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (category IN ('customer', 'vendor', 'courier', 'general', 'payment', 'missing_item', 'wrong_order', 'food_safety', 'late_run', 'other'));
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_status_check
  CHECK (status IN ('open', 'in_progress', 'investigating', 'resolved', 'closed'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_ticket_number
  ON public.support_tickets (ticket_number) WHERE ticket_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created
  ON public.support_tickets (status, created_at DESC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "support_tickets_select_own_or_admin" ON public.support_tickets;
CREATE POLICY "support_tickets_select_own_or_admin"
  ON public.support_tickets
  FOR SELECT
  USING (
    public.is_ops_admin()
    OR user_id = auth.uid()
    OR account_id::text = auth.uid()::text
  );

DROP POLICY IF EXISTS "support_tickets_insert_authenticated_or_service" ON public.support_tickets;
CREATE POLICY "support_tickets_insert_authenticated_or_service"
  ON public.support_tickets
  FOR INSERT
  WITH CHECK (
    auth.role() = 'service_role'
    OR auth.uid() IS NOT NULL
  );

DROP POLICY IF EXISTS "support_tickets_admin_update" ON public.support_tickets;
CREATE POLICY "support_tickets_admin_update"
  ON public.support_tickets
  FOR UPDATE
  USING (public.is_ops_admin())
  WITH CHECK (public.is_ops_admin());

-- ============================================================================
-- 4. COURIER BOND & WORKING CREDIT WALLET UNIFICATION
-- ============================================================================
-- Ensure public.couriers has required account & wallet columns before RPC / backfill
DO $$
BEGIN
  IF to_regclass('public.couriers') IS NOT NULL THEN
    ALTER TABLE public.couriers
      ADD COLUMN IF NOT EXISTS account_id uuid,
      ADD COLUMN IF NOT EXISTS user_id uuid,
      ADD COLUMN IF NOT EXISTS full_name text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
      ADD COLUMN IF NOT EXISTS credit_balance_pesewas integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS security_bond_pesewas integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS security_bond_status text NOT NULL DEFAULT 'unpaid',
      ADD COLUMN IF NOT EXISTS security_bond_reference text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.admin_credit_courier_bond_to_wallet(
  p_courier_account_id text,
  p_amount_pesewas integer DEFAULT 1500
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seed_amount integer := GREATEST(1500, COALESCE(p_amount_pesewas, 1500));
  v_ref text := 'BOND_SEED_' || p_courier_account_id;
  v_account_uuid uuid;
  v_courier_id uuid;
  v_current_balance integer := 0;
  v_next_balance integer := 0;
  v_already_seeded boolean := false;
  v_full_name text := 'Registered Courier';
  v_phone text := '';
  v_email text := '';
BEGIN
  IF NOT public.is_ops_admin() THEN
    RAISE EXCEPTION 'Only an authorized Chopify Admin can credit a courier bond to wallet.';
  END IF;

  IF to_regclass('public.couriers') IS NULL THEN
    RAISE EXCEPTION 'public.couriers table is missing.';
  END IF;

  BEGIN
    v_account_uuid := NULLIF(trim(p_courier_account_id), '')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    v_account_uuid := NULL;
  END;

  SELECT id, COALESCE(credit_balance_pesewas, 0)
  INTO v_courier_id, v_current_balance
  FROM public.couriers
  WHERE account_id::text = p_courier_account_id
     OR id::text = p_courier_account_id
  ORDER BY CASE WHEN account_id::text = p_courier_account_id THEN 0 ELSE 1 END
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    IF v_account_uuid IS NULL THEN
      RAISE EXCEPTION 'Invalid courier account ID: %', p_courier_account_id;
    END IF;

    IF to_regclass('public.portal_accounts') IS NOT NULL THEN
      SELECT
        COALESCE(NULLIF(full_name, ''), 'Registered Courier'),
        COALESCE(phone, ''),
        COALESCE(email, '')
      INTO v_full_name, v_phone, v_email
      FROM public.portal_accounts
      WHERE id = v_account_uuid
      LIMIT 1;
    END IF;

    INSERT INTO public.couriers (
      account_id,
      full_name,
      phone,
      email,
      status,
      security_bond_pesewas,
      security_bond_status,
      credit_balance_pesewas,
      updated_at
    )
    VALUES (
      v_account_uuid,
      COALESCE(v_full_name, 'Registered Courier'),
      COALESCE(v_phone, ''),
      COALESCE(v_email, ''),
      'active',
      v_seed_amount,
      'posted',
      0,
      now()
    )
    RETURNING id INTO v_courier_id;
    v_current_balance := 0;
  END IF;

  IF to_regclass('public.courier_credit_ledger') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.courier_credit_ledger
      WHERE courier_id = v_courier_id
        AND reference_id = v_ref
    ) INTO v_already_seeded;

    IF NOT v_already_seeded THEN
      v_next_balance := v_current_balance + v_seed_amount;

      UPDATE public.couriers
      SET
        credit_balance_pesewas = v_next_balance,
        security_bond_pesewas = GREATEST(COALESCE(security_bond_pesewas, 0), v_seed_amount),
        security_bond_status = 'posted',
        updated_at = now()
      WHERE id = v_courier_id;

      INSERT INTO public.courier_credit_ledger (
        courier_id,
        entry_type,
        amount_pesewas,
        balance_after_pesewas,
        reference_id,
        reason,
        created_at
      )
      VALUES (
        v_courier_id,
        'admin_adjustment',
        v_seed_amount,
        v_next_balance,
        v_ref,
        'Initial GH¢15.00 security deposit credited as starting courier working credit.',
        now()
      );
    ELSE
      v_next_balance := v_current_balance;
      UPDATE public.couriers
      SET
        security_bond_pesewas = GREATEST(COALESCE(security_bond_pesewas, 0), v_seed_amount),
        security_bond_status = 'posted',
        updated_at = now()
      WHERE id = v_courier_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'courier_id', v_courier_id,
    'courier_account_id', p_courier_account_id,
    'already_seeded', v_already_seeded,
    'credited_pesewas', CASE WHEN v_already_seeded THEN 0 ELSE v_seed_amount END,
    'balance_pesewas', v_next_balance
  );
END;
$$;

-- One-time backfill for any already-posted couriers stuck at zero working credit
DO $$
DECLARE
  v_rec record;
  v_ref text;
  v_next_bal integer;
BEGIN
  IF to_regclass('public.couriers') IS NOT NULL
     AND to_regclass('public.courier_credit_ledger') IS NOT NULL THEN
    FOR v_rec IN
      SELECT
        c.id AS courier_row_id,
        COALESCE(c.account_id::text, c.id::text) AS account_ref,
        COALESCE(c.security_bond_pesewas, 1500) AS bond_amt
      FROM public.couriers c
      WHERE c.security_bond_status = 'posted'
        AND COALESCE(c.credit_balance_pesewas, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM public.courier_credit_ledger l WHERE l.courier_id = c.id
        )
    LOOP
      v_ref := 'BOND_SEED_' || v_rec.account_ref;
      v_next_bal := GREATEST(1500, v_rec.bond_amt);

      UPDATE public.couriers
      SET credit_balance_pesewas = v_next_bal, updated_at = now()
      WHERE id = v_rec.courier_row_id;

      INSERT INTO public.courier_credit_ledger (
        courier_id, entry_type, amount_pesewas, balance_after_pesewas, reference_id, reason, created_at
      )
      VALUES (
        v_rec.courier_row_id,
        'admin_adjustment',
        v_next_bal,
        v_next_bal,
        v_ref,
        'Initial GH¢15.00 security deposit credited as starting courier working credit.',
        now()
      );
    END LOOP;
  END IF;
END $$;
