// Netherlands AFM "Klachtenuitvraag Retail" (KUR) XML export (upgrade 31).
//   Built to the AFM's published files on afm.nl/klachtenuitvraag-banken: KUR1 specification, KUR3
//   definitions and value ranges, KUR5 taxonomy (XSD, element KUR: Voorblad, Geaggregeerd, Granulair*) and
//   KUR6 reference value files. Selection (KUR1 §2.2): complaints received in the year, closed in the year,
//   or still open at year end. Dates are ISO yyyy-mm-dd (xs:date). Value labels must match the XSD
//   enumerations exactly — including the trailing space in "KYC / CDD ".
//   The published XSD is for reporting year 2023; the AFM issues a new one each year, so check the current
//   files before filing. Nothing is sent to the AFM: the firm uploads the file in the AFM Portaal.
import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { firmDate } from './reopening';

export const KUR_PRODUCTS = ['Betalen - Betaalrekening', 'Betalen - Betalingsverkeer', 'Betalen - Contant geld', 'Betalen - Passen', 'Betalen - Rekeningafschriften', 'Betalen - Limiet op de rekening', 'Betalen - Credit card', 'Betalen - Overig', 'Sparen - Vrij opneembaar', 'Sparen - Termijndeposito', 'Sparen - Afschriften', 'Sparen - Spaarpas', 'Sparen - Overig', 'Lenen - Limiet op de rekening', 'Lenen - Credit card', 'Lenen - Overig', 'Hypothecair krediet', 'Beleggingsproducten en financiële instrumenten', 'Verzekeringen', 'Pensioenen', 'Onbekend'] as const;
export const KUR_CAUSES = ['Kwaliteit of gebrek aan informatieverstrekking', 'Product niet passend/geschikt', 'Contractvoorwaarden/vergoedingen/kosten', 'Algemene administratie/klantenservice', 'IT-problemen', 'Dienst Online bankieren', 'KYC / CDD ', 'Fraude', 'Overig'] as const;
export type KurProduct = typeof KUR_PRODUCTS[number];
export type KurCause = typeof KUR_CAUSES[number];

/** Our products → AFM product (KUR3 "Product"). "other" is not a payment product, so Onbekend (needs ToelichtingOverig). */
export const PRODUCT_MAP: Record<string, KurProduct> = {
  payment_account: 'Betalen - Betaalrekening', card: 'Betalen - Passen', credit_transfer: 'Betalen - Betalingsverkeer', direct_debit: 'Betalen - Betalingsverkeer',
  e_money_wallet: 'Betalen - Overig', merchant_acquiring: 'Betalen - Overig', other: 'Onbekend',
};
/** Our categories → AFM cause (KUR3 "Oorzaak van de klacht"). */
export const CAUSE_MAP: Record<string, KurCause> = {
  unauthorised_transaction: 'Fraude', fraud_or_scam: 'Fraude', fees_and_charges: 'Contractvoorwaarden/vergoedingen/kosten', account_blocked_or_closed: 'KYC / CDD ',
  payment_delay_or_failure: 'Algemene administratie/klantenservice', refund_or_chargeback: 'Algemene administratie/klantenservice', customer_service: 'Algemene administratie/klantenservice',
  data_protection: 'Overig', other: 'Overig',
};
export const CUSTOMER_GROUPS = ['Betalen', 'Sparen', 'Lenen', 'Hypothecair_krediet', 'Beleggingsproducten', 'Verzekeringen', 'Pensioenen'] as const;
export type CustomerGroup = typeof CUSTOMER_GROUPS[number];

export type KurComplaint = { id: string; reference: string; received_at: string; closed_at: string | null; product: string | null; category: string | null; complainant_type: string | null; country_code: string | null; regulated: boolean | null };
export type KurAdr = { complaint_id: string; escalated_on: string | null; decision: string | null; decision_on: string | null };
export type KurRow = { reference: string; Startdatum: string; Einddatum: string; Status: 'Open' | 'Gesloten'; Product: KurProduct; Oorzaak: KurCause; Dienst: 'Onbekend'; Klager: 'Particulier' | 'Zakelijk'; Buitenland: 'Ja' | 'Nee' | 'Onbekend' };
export type KurInput = { year: number; licence: string; explanation: string; otherExplanation: string; customers: Partial<Record<CustomerGroup, number | null>>; newCustomers: Partial<Record<CustomerGroup, number | null>> };
export type KurReport = { rows: KurRow[]; excludedUnregulated: number; doorlooptijd: number; kifid: number; kifidSettled: number; needsOtherExplanation: boolean };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** KUR1 §2.2 selection and the granular rows, in the firm's time zone. */
export function buildKur(year: number, complaints: readonly KurComplaint[], adr: readonly KurAdr[], zone: string): KurReport {
  const start = `${year}-01-01`, end = `${year}-12-31`;
  let excludedUnregulated = 0;
  const rows: KurRow[] = [];
  for (const c of complaints) {
    const received = firmDate(c.received_at, zone);
    const closed = c.closed_at ? firmDate(c.closed_at, zone) : null;
    const inScope = received <= end && (closed === null || closed >= start);
    if (!inScope) continue;
    if (c.regulated === false) { excludedUnregulated++; continue; }
    const closedInYear = closed !== null && closed <= end;
    rows.push({
      reference: c.reference, Startdatum: received, Einddatum: closedInYear ? closed : '', Status: closedInYear ? 'Gesloten' : 'Open',
      Product: PRODUCT_MAP[c.product ?? ''] ?? 'Onbekend', Oorzaak: CAUSE_MAP[c.category ?? ''] ?? 'Overig', Dienst: 'Onbekend',
      Klager: c.complainant_type && c.complainant_type !== 'consumer' ? 'Zakelijk' : 'Particulier',
      Buitenland: !c.country_code ? 'Onbekend' : c.country_code === 'NL' ? 'Nee' : 'Ja',
    });
  }
  rows.sort((a, b) => a.Startdatum.localeCompare(b.Startdatum) || a.reference.localeCompare(b.reference));
  const closedRows = rows.filter(r => r.Status === 'Gesloten');
  const doorlooptijd = closedRows.length ? Math.ceil(closedRows.reduce((n, r) => n + dayDiff(r.Startdatum, r.Einddatum), 0) / closedRows.length) : -1;
  // Kifid complaints running at some point in the year, and those settled (schikking/coulance) in the year.
  const nl = new Set(complaints.filter(c => c.country_code === 'NL' && c.regulated !== false).map(c => c.id));
  const kifidCases = adr.filter(a => nl.has(a.complaint_id) && a.escalated_on && a.escalated_on <= end && (!a.decision_on || a.decision_on >= start));
  return {
    rows, excludedUnregulated, doorlooptijd, kifid: kifidCases.length,
    kifidSettled: kifidCases.filter(a => a.decision === 'settled' && a.decision_on && a.decision_on >= start && a.decision_on <= end).length,
    needsOtherExplanation: rows.some(r => r.Product === 'Onbekend' || r.Oorzaak === 'Overig'),
  };
}

/** What still blocks a valid file (KUR1 §4.1 and the XSD). */
export function kurProblems(r: KurReport, input: KurInput): string[] {
  const p: string[] = [];
  if (!/^\d{8}$/.test(input.licence.trim())) p.push('Enter the 8-digit licence number from the AFM information request.');
  const missing = (v: KurInput['customers']) => CUSTOMER_GROUPS.filter(g => !Number.isInteger(v[g]) || (v[g] ?? -1) < 0).map(g => g.replaceAll('_', ' '));
  const m1 = missing(input.customers), m2 = missing(input.newCustomers);
  if (m1.length) p.push(`Enter the number of customers (0 if none) for: ${m1.join(', ')}.`);
  if (m2.length) p.push(`Enter the number of new customers (0 if none) for: ${m2.join(', ')}.`);
  if (r.rows.length === 0 && !input.explanation.trim()) p.push('No complaints to report: explain why in Toelichting (required by the AFM).');
  if (r.needsOtherExplanation && !input.otherExplanation.trim()) p.push('Some complaints use "Onbekend" product or "Overig" cause: explain them in ToelichtingOverig.');
  if (input.explanation.length > 500 || input.otherExplanation.length > 500) p.push('Each explanation can be at most 500 characters.');
  return p;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The XML file in the KUR taxonomy's element order. */
export function kurXml(r: KurReport, input: KurInput): string {
  const n = (v: number | null | undefined) => String(Number.isInteger(v) ? v : -1);
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<KUR>', '  <Voorblad>',
    `    <Vergunningnummer>${esc(input.licence.trim())}</Vergunningnummer>`, `    <Rapportageperiode>${input.year}</Rapportageperiode>`,
    `    <Toelichting>${esc(input.explanation.trim())}</Toelichting>`, `    <ToelichtingOverig>${esc(input.otherExplanation.trim())}</ToelichtingOverig>`,
    '  </Voorblad>', '  <Geaggregeerd>', `    <Doorlooptijd>${r.doorlooptijd}</Doorlooptijd>`,
    ...CUSTOMER_GROUPS.map(g => `    <Klanten_${g}>${n(input.customers[g])}</Klanten_${g}>`),
    ...CUSTOMER_GROUPS.map(g => `    <Klanten_${g}_nieuw>${n(input.newCustomers[g])}</Klanten_${g}_nieuw>`),
    `    <Kifidklachten>${r.kifid}</Kifidklachten>`, `    <Kifid_schikking_coulance>${r.kifidSettled}</Kifid_schikking_coulance>`, '  </Geaggregeerd>',
    ...r.rows.flatMap(row => ['  <Granulair>', ...(['Startdatum', 'Einddatum', 'Status', 'Product', 'Oorzaak', 'Dienst', 'Klager', 'Buitenland'] as const).map(k => `    <${k}>${esc(row[k])}</${k}>`), '  </Granulair>']),
    '</KUR>'];
  return lines.join('\n') + '\n';
}

/** Counts for the on-screen check before downloading. */
export function kurSummary(r: KurReport) {
  const count = <K extends keyof KurRow>(k: K) => Object.entries(r.rows.reduce<Record<string, number>>((m, row) => ({ ...m, [row[k]]: (m[row[k]] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  return { total: r.rows.length, open: r.rows.filter(x => x.Status === 'Open').length, closed: r.rows.filter(x => x.Status === 'Gesloten').length, byProduct: count('Product'), byCause: count('Oorzaak'), abroad: r.rows.filter(x => x.Buitenland === 'Ja').length, business: r.rows.filter(x => x.Klager === 'Zakelijk').length };
}

export const kurQuery = (orgId: string, year: number) => queryOptions({
  queryKey: ['afm-kur', orgId, year],
  queryFn: async () => {
    const page = async <T,>(fetch: (offset: number) => PromiseLike<{ data: T[] | null; error: unknown }>) => { const out: T[] = []; for (let o = 0; ; o += 500) { const { data, error } = await fetch(o); if (error) throw error; out.push(...(data ?? [])); if ((data?.length ?? 0) < 500) break; } return out; };
    // A day of margin either side; buildKur applies the exact firm-time-zone selection.
    const complaints = await page<KurComplaint>(o => supabase.from('complaints').select('id,reference,received_at,closed_at,product,category,complainant_type,country_code,regulated').eq('org_id', orgId)
      .lte('received_at', `${year + 1}-01-02T00:00:00Z`).or(`closed_at.is.null,closed_at.gte.${year - 1}-12-31T00:00:00Z`).order('id').range(o, o + 499) as never);
    const adr = await page<KurAdr>(o => supabase.from('adr_cases').select('complaint_id,escalated_on,decision,decision_on').eq('org_id', orgId).order('id').range(o, o + 499) as never);
    return { complaints, adr };
  },
});
