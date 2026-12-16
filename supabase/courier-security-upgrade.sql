-- Apply after the existing Supabase operations schema.
-- Courier identity is verified in person or over live video; this upgrade stores review
-- outcomes only and does not create or delete Ghana Card/selfie media.

BEGIN;

CREATE OR REPLACE FUNCTION public.is_chopgate_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.portal_accounts AS account
    WHERE account.auth_user_id = (SELECT auth.uid())
      AND account.role = 'admin'
      AND account.onboarding_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.owns_chopgate_courier(target_courier_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.couriers AS courier
    LEFT JOIN public.portal_accounts AS account ON account.id = courier.account_id
    WHERE courier.id = target_courier_id
      AND (
        courier.user_id = (SELECT auth.uid())
        OR account.auth_user_id = (SELECT auth.uid())
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_chopgate_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.owns_chopgate_courier(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_chopgate_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owns_chopgate_courier(uuid) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.courier_identity_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES public.couriers(id) ON DELETE CASCADE,
  verification_method text NOT NULL CHECK (verification_method IN ('in_person', 'live_video')),
  challenge_type text NOT NULL CHECK (challenge_type IN ('blink', 'turn_head', 'hold_code')),
  ghana_card_seen boolean NOT NULL DEFAULT false,
  face_match_confirmed boolean NOT NULL DEFAULT false,
  liveness_passed boolean NOT NULL DEFAULT false,
  result text NOT NULL CHECK (result IN ('verified', 'rejected')),
  reviewer_auth_user_id uuid NOT NULL REFERENCES auth.users(id),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    result <> 'verified'
    OR (ghana_card_seen AND face_match_confirmed AND liveness_passed)
  )
);

CREATE INDEX IF NOT EXISTS courier_identity_reviews_courier_reviewed_idx
  ON public.courier_identity_reviews (courier_id, reviewed_at DESC);

ALTER TABLE public.courier_identity_reviews ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.courier_identity_reviews TO service_role;
GRANT SELECT, INSERT ON public.courier_identity_reviews TO authenticated;

DROP POLICY IF EXISTS "Courier can read own profile" ON public.couriers;
CREATE POLICY "Courier can read own profile" ON public.couriers
  FOR SELECT TO authenticated
  USING (public.owns_chopgate_courier(id) OR public.is_chopgate_admin());

DROP POLICY IF EXISTS "Courier can read own credit ledger" ON public.courier_credit_ledger;
CREATE POLICY "Courier can read own credit ledger" ON public.courier_credit_ledger
  FOR SELECT TO authenticated
  USING (public.owns_chopgate_courier(courier_id) OR public.is_chopgate_admin());

DROP POLICY IF EXISTS "Courier can read own bond ledger" ON public.courier_bond_ledger;
CREATE POLICY "Courier can read own bond ledger" ON public.courier_bond_ledger
  FOR SELECT TO authenticated
  USING (public.owns_chopgate_courier(courier_id) OR public.is_chopgate_admin());

DROP POLICY IF EXISTS "Courier and admin can read identity review" ON public.courier_identity_reviews;
CREATE POLICY "Courier and admin can read identity review" ON public.courier_identity_reviews
  FOR SELECT TO authenticated
  USING (public.owns_chopgate_courier(courier_id) OR public.is_chopgate_admin());

DROP POLICY IF EXISTS "Admin can record identity review" ON public.courier_identity_reviews;
CREATE POLICY "Admin can record identity review" ON public.courier_identity_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_chopgate_admin()
    AND reviewer_auth_user_id = (SELECT auth.uid())
  );

UPDATE public.platform_settings
SET courier_min_credit_pesewas = 1500,
    courier_required_bond_pesewas = 1500,
    courier_probation_drops_limit = 3
WHERE id = 1;

UPDATE public.couriers
SET probation_limit_drops = 3,
    probation_graduated = probation_completed_drops >= 3
WHERE probation_graduated = false;

COMMIT;
