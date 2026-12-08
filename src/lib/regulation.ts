// Regulated vs unregulated complaints and who may take a complaint to the ombudsman / ADR body.
// Mirrors public.adr_eligibility (migration 0065); a test compares both for every country and type.
// Sources checked Dec 2026: fspo.ie "Can I complain?"; FCA DISP 2.7 and financial-ombudsman.org.uk
// "Who we can help"; bde.es "Alcance de la función"; Rzecznik Finansowy (art. 40 of the 2015 Act);
// Code monétaire et financier art. L316-1; Kifid reglement (small-business route = business lending).

export const COMPLAINANT_TYPES = {
  consumer: 'Consumer (personal use)',
  sole_trader: 'Sole trader or self-employed',
  micro_enterprise: 'Micro-enterprise (company, under 10 staff, up to €2m)',
  small_business: 'Small business',
  larger_business: 'Larger business',
} as const;
export type ComplainantType = keyof typeof COMPLAINANT_TYPES;
export function asComplainantType(v: string | null | undefined): ComplainantType {
  return v && Object.hasOwn(COMPLAINANT_TYPES, v) ? v as ComplainantType : 'consumer';
}

export const UNREGULATED_REASONS = {
  outside_regulated_services: 'Not about a regulated payment or e-money service',
  not_a_customer: 'Complainant is not a customer or payment service user',
  other: 'Other reason (explain)',
} as const;
export type UnregulatedReason = keyof typeof UNREGULATED_REASONS;

/** yes = can go to the ombudsman; check = eligible only under a size threshold (treated as eligible); no = no route. */
export type Eligibility = 'yes' | 'check' | 'no';

const NOTES: Record<string, string> = {
  ES: 'Banco de España accepts complaints from any customer, individual or company.',
  GB: 'The Financial Ombudsman Service accepts consumers and micro-enterprises, and small businesses with turnover under £6.5m and fewer than 50 staff or a balance sheet under £5m. If in doubt, treat the business as eligible (DISP 2.7).',
  IE: 'The FSPO accepts consumers, and sole traders, partnerships, clubs, charities and companies with turnover of €3m or less in the previous financial year (group turnover counts).',
  PL: 'The Rzecznik Finansowy accepts natural persons only, including sole traders. Companies cannot go there.',
  FR: 'Consumer mediation (Code monétaire et financier, article L316-1) covers consumers only. Some mediators also accept professionals under their charter: check yours.',
  NL: 'Kifid accepts consumers for payment services. Its small-business route covers business lending only.',
};
const DEFAULT_NOTE = 'Payment services ADR is guaranteed for consumers. Whether businesses can go depends on the ADR body: check its rules.';

export function adrEligibility(country: string | null | undefined, type: ComplainantType): Eligibility {
  if (type === 'consumer' || country === 'ES') return 'yes';
  if (country === 'GB') return type === 'sole_trader' || type === 'micro_enterprise' ? 'yes' : type === 'small_business' ? 'check' : 'no';
  if (country === 'IE') return type === 'larger_business' ? 'no' : 'check';
  if (country === 'PL') return type === 'sole_trader' ? 'yes' : 'no';
  if (country === 'FR' || country === 'NL') return 'no';
  return 'check';
}
export function eligibilityNote(country: string | null | undefined) {
  return (country && NOTES[country]) ?? DEFAULT_NOTE;
}

export type Classification = { regulated?: boolean | null | undefined; complainant_type?: string | null | undefined; country_code?: string | null | undefined };
export type AdrRoute = { open: boolean; eligibility: Eligibility; label: string; detail: string };
/** Whether this complaint can go to the ombudsman / ADR body, with the wording shown on the case. */
export function adrRoute(c: Classification, body?: string | null | undefined): AdrRoute {
  const type = asComplainantType(c.complainant_type);
  const name = body?.trim() ? `the ombudsman (${body.trim()})` : 'the ombudsman';
  if (c.regulated === false) return { open: false, eligibility: 'no', label: 'No ombudsman route', detail: `Unregulated complaints cannot be referred to ${name}. The final response must not offer a referral.` };
  const eligibility = adrEligibility(c.country_code, type);
  if (eligibility === 'no') return { open: false, eligibility, label: 'No ombudsman route', detail: `${COMPLAINANT_TYPES[type]} complainants cannot go to ${name}. ${eligibilityNote(c.country_code)}` };
  if (eligibility === 'check') return { open: true, eligibility, label: 'Ombudsman route open — confirm size', detail: `${eligibilityNote(c.country_code)} Until confirmed, the route stays open and the referral goes in the final response.` };
  return { open: true, eligibility, label: 'Ombudsman route open', detail: `The final response must explain how to refer the complaint to ${name}.` };
}

/** Wording for the final response when there is no ombudsman route, in the letter language (English otherwise). */
export const NO_ROUTE_TEXT: Record<string, string> = {
  en: 'This letter is our final response. Your complaint is not one that an ombudsman or alternative dispute resolution body can consider, so we cannot refer you to one. You keep any other rights you may have, including the right to go to court.',
  fr: 'Cette lettre constitue notre réponse définitive. Votre réclamation ne relève pas d’un médiateur ni d’un autre organisme de règlement extrajudiciaire des litiges ; nous ne pouvons donc pas vous orienter vers l’un d’eux. Vous conservez tous vos autres droits, notamment celui de saisir la justice.',
  es: 'Esta carta constituye nuestra respuesta definitiva. Su reclamación no puede ser examinada por un servicio de reclamaciones ni por una entidad de resolución alternativa de litigios, por lo que no podemos remitirle a ninguno. Conserva cualquier otro derecho que le corresponda, incluido el de acudir a los tribunales.',
  pl: 'Niniejsze pismo stanowi naszą ostateczną odpowiedź. Reklamacja nie może zostać rozpatrzona przez rzecznika ani podmiot pozasądowego rozwiązywania sporów, dlatego nie możemy wskazać takiego podmiotu. Zachowują Państwo wszystkie inne przysługujące prawa, w tym prawo do dochodzenia roszczeń przed sądem.',
  nl: 'Deze brief is ons definitieve antwoord. Uw klacht kan niet worden voorgelegd aan een ombudsman of een andere geschillencommissie. Daarom kunnen wij u niet naar zo’n instantie verwijzen. U behoudt al uw andere rechten, waaronder het recht om naar de rechter te gaan.',
  de: 'Dieses Schreiben ist unsere abschließende Antwort. Ihre Beschwerde kann nicht von einer Ombudsstelle oder einer anderen Stelle zur alternativen Streitbeilegung geprüft werden, daher können wir Sie an keine solche Stelle verweisen. Alle anderen Rechte, einschließlich des Rechtswegs, bleiben Ihnen erhalten.',
};
export function noRouteText(language: string) { return NO_ROUTE_TEXT[language] ?? NO_ROUTE_TEXT['en']!; }

const ADR_FIELD = /\{(adr_referral|adr_body_name|adr_body_contact)\}/;
/** For a complaint with no ombudsman route: replaces every template paragraph that refers to the ombudsman
 *  with one no-route paragraph in the letter language. Paragraphs are separated by blank lines. */
/** Replaces ombudsman paragraphs with the no-route paragraph (final responses), or just removes them (`replace` false: acknowledgements). */
export function withoutAdrReferral(template: string, language: string, replace = true) {
  const parts = template.split(/(\n[ \t]*\n)/);
  let replaced = false;
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const para = parts[i] ?? '', sep = parts[i + 1];
    if (ADR_FIELD.test(para)) {
      if (replaced) continue;
      replaced = true;
      if (replace) out.push(noRouteText(language));
      else continue;
    } else out.push(para);
    if (sep !== undefined) out.push(sep);
  }
  return { text: out.join('').replace(/(\n[ \t]*\n){2,}/g, '\n\n').replace(/\n[ \t]*\n$/, ''), replaced };
}

/** The ADR body's name appears in the letter: a no-route final response must not offer a referral. */
export function offersReferral(body: string, adrName?: string | null) {
  const n = adrName?.trim();
  return !!n && body.toLowerCase().includes(n.toLowerCase());
}

/** Readable value for a classification field in the timeline. */
export function classificationValue(field: string, value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'regulated') return value === false ? 'Unregulated' : 'Regulated';
  if (field === 'complainant_type') return COMPLAINANT_TYPES[asComplainantType(String(value))];
  if (field === 'unregulated_reason') return (UNREGULATED_REASONS as Record<string, string>)[String(value)] ?? String(value);
  return String(value);
}

export function classificationLabel(c: Classification) {
  return c.regulated === false ? 'Unregulated' : 'Regulated';
}
