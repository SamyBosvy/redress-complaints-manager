CREATE FUNCTION public.public_form_link(_org uuid) RETURNS uuid
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT f.id FROM public.public_complaint_forms f WHERE f.org_id=_org AND f.enabled AND public.is_org_member(_org) $function$;
REVOKE EXECUTE ON FUNCTION public.public_form_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_form_link(uuid) TO authenticated, service_role;