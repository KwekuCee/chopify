-- Apply after supabase_ops_schema.sql and courier-security-upgrade.sql.
-- Live orders are stored separately from preview_orders and contain private handover data.

BEGIN;

ALTER TABLE public.couriers
  ADD COLUMN IF NOT EXISTS liveness_status text NOT NULL DEFAULT 'not_submitted'
    CHECK (liveness_status IN ('not_submitted', 'submitted', 'verified', 'rejected')),
  ADD COLUMN IF NOT EXISTS security_bond_pesewas integer NOT NULL DEFAULT 0
    CHECK (security_bond_pesewas >= 0),
  ADD COLUMN IF NOT EXISTS security_bond_status text NOT NULL DEFAULT 'unpaid'
    CHECK (security_bond_status IN ('unpaid', 'pending_review', 'posted', 'slashed', 'refunded')),
  ADD COLUMN IF NOT EXISTS security_bond_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS probation_completed_drops integer NOT NULL DEFAULT 0
    CHECK (probation_completed_drops >= 0),
  ADD COLUMN IF NOT EXISTS probation_limit_drops integer NOT NULL DEFAULT 3
    CHECK (probation_limit_drops >= 1),
  ADD COLUMN IF NOT EXISTS probation_graduated boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.chopgate_live_orders (
  id text PRIMARY KEY,
  order_number text NOT NULL UNIQUE,
  customer_account_id text,
  customer_phone text NOT NULL DEFAULT '',
  vendor_id text NOT NULL,
  assigned_courier_id text,
  status text NOT NULL CHECK (
    status IN (
      'placed', 'awaiting_payment', 'accepted', 'preparing', 'ready',
      'picked_up', 'at_gate', 'delivered', 'cancelled', 'locked'
    )
  ),
  order_data jsonb NOT NULL CHECK (jsonb_typeof(order_data) = 'object'),
  emit_events boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (order_data->>'id' = id),
  CHECK (order_data->>'orderNumber' = order_number),
  CHECK (order_data->>'status' = status)
);

CREATE INDEX IF NOT EXISTS chopgate_live_orders_customer_created_idx
  ON public.chopgate_live_orders (customer_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chopgate_live_orders_vendor_created_idx
  ON public.chopgate_live_orders (vendor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chopgate_live_orders_courier_status_idx
  ON public.chopgate_live_orders (assigned_courier_id, status);
CREATE INDEX IF NOT EXISTS chopgate_live_orders_status_created_idx
  ON public.chopgate_live_orders (status, created_at DESC);

ALTER TABLE public.chopgate_live_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chopgate_live_orders FROM anon, authenticated;
GRANT ALL ON public.chopgate_live_orders TO service_role;

-- This table contains routing metadata only; customer details and handover codes stay private.
CREATE TABLE IF NOT EXISTS public.chopgate_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL,
  vendor_id text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('order_created', 'ready_for_delivery')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chopgate_order_events_vendor_created_idx
  ON public.chopgate_order_events (vendor_id, occurred_at DESC);

ALTER TABLE public.chopgate_order_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Read minimal order notification events" ON public.chopgate_order_events;
CREATE POLICY "Read minimal order notification events" ON public.chopgate_order_events
  FOR SELECT TO anon, authenticated USING (true);
REVOKE ALL ON public.chopgate_order_events FROM anon, authenticated;
GRANT SELECT ON public.chopgate_order_events TO anon, authenticated;
GRANT ALL ON public.chopgate_order_events TO service_role;

CREATE OR REPLACE FUNCTION public.publish_chopgate_order_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.emit_events THEN
    INSERT INTO public.chopgate_order_events (order_id, vendor_id, event_type)
    VALUES (NEW.id, NEW.vendor_id, 'order_created');
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_chopgate_order_ready()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.emit_events AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'ready' THEN
    INSERT INTO public.chopgate_order_events (order_id, vendor_id, event_type)
    VALUES (NEW.id, NEW.vendor_id, 'ready_for_delivery');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chopgate_order_created_event ON public.chopgate_live_orders;
CREATE TRIGGER chopgate_order_created_event
  AFTER INSERT ON public.chopgate_live_orders
  FOR EACH ROW EXECUTE FUNCTION public.publish_chopgate_order_created();

DROP TRIGGER IF EXISTS chopgate_order_ready_event ON public.chopgate_live_orders;
CREATE TRIGGER chopgate_order_ready_event
  AFTER UPDATE OF status ON public.chopgate_live_orders
  FOR EACH ROW EXECUTE FUNCTION public.publish_chopgate_order_ready();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'chopgate_order_events'
     ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.chopgate_order_events';
  END IF;
END;
$$;

COMMIT;
