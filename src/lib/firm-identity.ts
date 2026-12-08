// Corporate identity and regulatory status printed at the foot of every letter (PDF and copied text).
// Wording is per letter language; only the fields the firm has filled in are shown.
export type FirmIdentity = {
  legal_name: string;
  registered_office?: string | null;
  company_number?: string | null;
  regulator?: string | null;
  regulator_reference?: string | null;
};

type Words = { office: string; number: string; regulated: (regulator: string) => string; reference: (ref: string) => string };
const WORDS: Record<string, Words> = {
  en: { office: 'Registered office', number: 'Company number', regulated: r => `Regulated by ${r}`, reference: x => `reference ${x}` },
  fr: { office: 'Siège social', number: "Numéro d'immatriculation", regulated: r => `Établissement agréé et contrôlé par ${r}`, reference: x => `référence ${x}` },
  es: { office: 'Domicilio social', number: 'Número de registro', regulated: r => `Entidad regulada por ${r}`, reference: x => `referencia ${x}` },
  pt: { office: 'Sede social', number: 'Número de registo', regulated: r => `Entidade regulada por ${r}`, reference: x => `referência ${x}` },
  pl: { office: 'Siedziba', number: 'Numer rejestrowy', regulated: r => `Podmiot nadzorowany przez ${r}`, reference: x => `numer referencyjny ${x}` },
  nl: { office: 'Statutaire zetel', number: 'Registratienummer', regulated: r => `Onder toezicht van ${r}`, reference: x => `referentie ${x}` },
  de: { office: 'Sitz der Gesellschaft', number: 'Registernummer', regulated: r => `Beaufsichtigt durch ${r}`, reference: x => `Referenznummer ${x}` },
  it: { office: 'Sede legale', number: 'Numero di iscrizione', regulated: r => `Soggetto vigilato da ${r}`, reference: x => `numero di riferimento ${x}` },
};
const words = (language?: string | null) => WORDS[language ?? 'en'] ?? WORDS['en']!;
const clean = (v?: string | null) => (v ?? '').replace(/\s*\n\s*/g, ', ').trim();

/** "Regulated by <regulator> (reference <ref>)." — empty when no regulator is set. */
export function regulatoryStatement(firm: FirmIdentity, language?: string | null) {
  const w = words(language), regulator = clean(firm.regulator), ref = clean(firm.regulator_reference);
  if (!regulator) return '';
  return `${w.regulated(regulator)}${ref ? ` (${w.reference(ref)})` : ''}.`;
}

/** Footer lines: identity line (name, registered office, company number) then the regulatory statement. */
export function letterFooter(firm: FirmIdentity, language?: string | null): string[] {
  const w = words(language), name = clean(firm.legal_name), office = clean(firm.registered_office), number = clean(firm.company_number);
  // French typography puts a space before the colon.
  const colon = language === 'fr' ? ' : ' : ': ';
  const identity = [name, office && `${w.office}${colon}${office}`, number && `${w.number}${colon}${number}`].filter(Boolean).join('. ');
  // A footer with only the firm name adds nothing the letterhead doesn't already show.
  const lines = [office || number ? `${identity}.` : '', regulatoryStatement(firm, language)].filter(Boolean);
  return lines;
}

/** Letter text as copied for pasting into an email: body, then the footer. */
export function withFooter(text: string, firm: FirmIdentity | null | undefined, language?: string | null) {
  const footer = firm ? letterFooter(firm, language) : [];
  return footer.length ? `${text}\n\n—\n${footer.join('\n')}` : text;
}
