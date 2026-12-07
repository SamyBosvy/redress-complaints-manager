-- A newly signed-up invitee with no firm lands on the setup wizard. This lets the app show
-- them their open invitations instead (firm name, role, expiry) so they accept rather than
-- create a second firm. Only the caller's own verified email is matched; no tokens returned.
-- Safe to re-run.
CREATE OR REPLACE FUNCTION public.my_pending_invites()
RETURNS TABLE(legal_name text, role public.app_role, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.legal_name, i.role, i.expires_at
  FROM public.org_invites i
  JOIN public.organisations o ON o.id = i.org_id
  JOIN auth.users u ON u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
  WHERE i.email = lower(btrim(u.email))
    AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    AND NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = i.org_id AND m.user_id = auth.uid())
  ORDER BY i.expires_at DESC
  LIMIT 10
$$;
REVOKE ALL ON FUNCTION public.my_pending_invites() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON FUNCTION public.my_pending_invites() FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'GRANT EXECUTE ON FUNCTION public.my_pending_invites() TO authenticated'; END IF;
END $$;
