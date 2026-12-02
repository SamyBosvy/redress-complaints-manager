-- Final responses use {adr_referral}: FCA DISP 1 Annex 3 wording for the FOS, FSPO details for Ireland, generic otherwise.
CREATE OR REPLACE FUNCTION public.seed_templates(_org uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE adr text := E'\n\n{adr_referral}';
BEGIN
  INSERT INTO public.templates (org_id, kind, language, subject, body) VALUES
  (_org,'acknowledgement','en','Your complaint {reference}', E'Dear {customer_name},\n\nThank you for contacting us. We received your complaint on {date_received} and our reference is {reference}.\n\nWe will send you our final response by {final_deadline}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'holding','en','Update on your complaint {reference}', E'Dear {customer_name},\n\nWe are still investigating your complaint {reference}. We have not been able to complete our investigation because [reason for the delay].\n\nWe will send you our final response by {final_deadline}.\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'final_upheld','en','Final response to your complaint {reference}', E'Dear {customer_name},\n\nWe have completed our investigation of your complaint received on {date_received}. We uphold your complaint.\n\n[Findings and remedy]' || adr || E'\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'final_partially_upheld','en','Final response to your complaint {reference}', E'Dear {customer_name},\n\nWe have completed our investigation of your complaint received on {date_received}. We partially uphold your complaint.\n\n[Findings and remedy]' || adr || E'\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'final_not_upheld','en','Final response to your complaint {reference}', E'Dear {customer_name},\n\nWe have completed our investigation of your complaint received on {date_received}. We do not uphold your complaint.\n\n[Findings and reasons]' || adr || E'\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'information_request','en','Information needed for your complaint {reference}', E'Dear {customer_name},\n\nTo investigate your complaint {reference}, we need the following information:\n\n[Information needed]\n\nYours sincerely,\n{agent_name}\n{firm_name}'),
  (_org,'closure','en','Your complaint {reference} is closed', E'Dear {customer_name},\n\nWe have now closed your complaint {reference}.\n\nYours sincerely,\n{agent_name}\n{firm_name}')
  ON CONFLICT DO NOTHING;
END $$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.seed_templates(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
UPDATE public.templates SET body = replace(body, 'If you are not satisfied with our response, you may refer your complaint to {adr_body_name} free of charge. Contact: {adr_body_contact}.', '{adr_referral}'), updated_at = now()
WHERE language = 'en' AND custom_type_id IS NULL AND kind IN ('final_upheld','final_partially_upheld','final_not_upheld')
  AND position('If you are not satisfied with our response, you may refer your complaint to {adr_body_name} free of charge. Contact: {adr_body_contact}.' IN body) > 0;
