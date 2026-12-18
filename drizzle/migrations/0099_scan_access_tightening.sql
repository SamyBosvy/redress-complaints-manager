-- Date helpers: a signed-in caller only gets an answer for a firm they belong to.
-- Service, trigger and public-form paths have no signed-in user and are unchanged.
CREATE OR REPLACE FUNCTION public.firm_date(_org uuid, _at timestamp with time zone)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ SELECT (_at AT TIME ZONE time_zone)::date FROM public.organisations WHERE id=_org AND (auth.uid() IS NULL OR public.is_org_member(_org)) $function$;

CREATE OR REPLACE FUNCTION public.add_business_days(_org uuid, _country text, _start date, _n integer)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE d date := _start; c int := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_org_member(_org) THEN RETURN NULL; END IF;
  IF _n <= 0 THEN RETURN _start; END IF;
  WHILE c < _n LOOP
    d := d + 1;
    IF public.is_business_day(_org, _country, d) THEN c := c + 1; END IF;
  END LOOP;
  RETURN d;
END $function$;

CREATE OR REPLACE FUNCTION public.business_days_between(_org uuid, _country text, _from date, _to date)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN auth.uid() IS NOT NULL AND NOT public.is_org_member(_org) THEN NULL
  WHEN _to >= _from THEN
    (SELECT count(*)::int FROM generate_series(_from + 1, _to, interval '1 day') g WHERE public.is_business_day(_org, _country, g::date))
  ELSE
    -(SELECT count(*)::int FROM generate_series(_to + 1, _from, interval '1 day') g WHERE public.is_business_day(_org, _country, g::date))
  END
$function$;

CREATE OR REPLACE FUNCTION public.extended_due_date(_org uuid, _country text, _start date, _n integer, _unit text)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN auth.uid() IS NOT NULL AND NOT public.is_org_member(_org) THEN NULL
  ELSE CASE _unit
    WHEN 'calendar_months' THEN (_start + make_interval(months => _n))::date
    WHEN 'calendar_weeks' THEN _start + 7 * _n
    WHEN 'calendar_days' THEN _start + _n
    ELSE public.add_business_days(_org, _country, _start, _n) END END
$function$;

-- Only reached through the guarded helpers above (all run with definer rights).
REVOKE EXECUTE ON FUNCTION public.is_business_day(uuid, text, date) FROM PUBLIC, anon, authenticated;

-- Read access now matches the roles the screens are meant for.
DROP POLICY systemic_alerts_read ON public.systemic_alerts;
CREATE POLICY systemic_alerts_read ON public.systemic_alerts FOR SELECT TO authenticated
  USING (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','read_only']::public.app_role[]));

DROP POLICY remediation_programmes_read ON public.remediation_programmes;
CREATE POLICY remediation_programmes_read ON public.remediation_programmes FOR SELECT TO authenticated
  USING (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','read_only']::public.app_role[]));

DROP POLICY remediation_customers_read ON public.remediation_customers;
CREATE POLICY remediation_customers_read ON public.remediation_customers FOR SELECT TO authenticated
  USING (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','read_only']::public.app_role[]));

DROP POLICY ombudsman_cases_read ON public.ombudsman_cases;
CREATE POLICY ombudsman_cases_read ON public.ombudsman_cases FOR SELECT TO authenticated
  USING (public.has_org_role(org_id, ARRAY['org_admin','complaints_manager','agent','read_only']::public.app_role[]));