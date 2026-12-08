-- UK summary resolution communication wording (FCA DISP 1.5.4R). Safe to re-run.
--   DISP 1.5.4R requires the SRC to (2) say the customer may be able to refer the complaint to the Financial
--   Ombudsman Service if they later become dissatisfied, (3) say whether the firm consents to waive the time limits,
--   using the DISP 1 Annex 3 wording, (4) give the FOS website and (5) refer to further information on it.
--   The starter SRC only did (2) and (4). It now carries {adr_referral} (DISP 1 Annex 3 wording (1) + the FOS's
--   official contacts incl. website) and a sentence pointing to the FOS website. Updated for every firm whose SRC
--   still has the starter paragraph (edited text elsewhere in the letter is kept), for new firms (seed_templates)
--   and for the demo's sent SRC (Lucy Hammond).

UPDATE public.templates
SET body = replace(body,
  'If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}, free of charge. You can contact them at {adr_body_contact}.',
  E'If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}.\n\n{adr_referral}\n\nYou can find more information about the {adr_body_name} and how it works on its website.'),
  updated_at = now()
WHERE kind = 'summary_resolution' AND language = 'en' AND custom_type_id IS NULL
  AND position('If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}, free of charge. You can contact them at {adr_body_contact}.' in body) > 0;

DO $do$ DECLARE d text;
  old_para text := $o$If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}, free of charge. You can contact them at {adr_body_contact}.$o$;
  new_para text := $n$If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the {adr_body_name}.\n\n{adr_referral}\n\nYou can find more information about the {adr_body_name} and how it works on its website.$n$;
  demo_old text := $o$If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the Financial Ombudsman Service, free of charge. You can contact the Financial Ombudsman Service at Exchange Tower, London E14 9SR, by phone on 0800 023 4567, or online at www.financial-ombudsman.org.uk.$o$;
  demo_new text := $n$If you later become dissatisfied with the resolution of your complaint, you may be able to refer it to the Financial Ombudsman Service.\n\nYou have the right to refer your complaint to the Financial Ombudsman Service, free of charge – but you must do so within six months of the date of this letter.\n\nIf you do not refer your complaint in time, the Ombudsman will not have our permission to consider your complaint and so will only be able to do so in very limited circumstances. For example, if the Ombudsman believes that the delay was as a result of exceptional circumstances.\n\nYou can contact the Financial Ombudsman Service at Exchange Tower, London E14 9SR, by phone on 0800 023 4567, by email at complaint.info@financial-ombudsman.org.uk or online at www.financial-ombudsman.org.uk.\n\nYou can find more information about the Financial Ombudsman Service and how it works on its website.$n$;
BEGIN
  d := pg_get_functiondef('public.seed_templates(uuid)'::regprocedure);
  IF position(old_para in d) > 0 THEN EXECUTE replace(d, old_para, new_para); END IF;
  d := pg_get_functiondef('public.demo_seed()'::regprocedure);
  IF position(demo_old in d) > 0 THEN EXECUTE replace(d, demo_old, demo_new); END IF;
END $do$;
