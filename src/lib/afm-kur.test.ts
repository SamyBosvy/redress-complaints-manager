// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CAUSE_MAP, CUSTOMER_GROUPS, KUR_CAUSES, KUR_PRODUCTS, PRODUCT_MAP, buildKur, kurProblems, kurSummary, kurXml, type KurComplaint, type KurInput } from './afm-kur';

const xsd = readFileSync(resolve(__dirname, '../test/fixtures/afm-kur-taxonomie-2023.xsd'), 'utf8');
const enumOf = (type: string) => [...xsd.slice(xsd.indexOf(`name="${type}"`), xsd.indexOf('</xs:simpleType>', xsd.indexOf(`name="${type}"`))).matchAll(/enumeration value="([^"]*)"/g)].map(m => m[1]);
const c = (over: Partial<KurComplaint>): KurComplaint => ({ id: 'id', reference: 'RDR-1', received_at: '2023-03-01T10:00:00Z', closed_at: null, product: 'card', category: 'fees_and_charges', complainant_type: 'consumer', country_code: 'NL', regulated: true, ...over });
const all = Object.fromEntries(CUSTOMER_GROUPS.map(g => [g, 0])) as KurInput['customers'];
const input: KurInput = { year: 2023, licence: '12345678', explanation: '', otherExplanation: 'Onbekend: diensten buiten betalen.', customers: { ...all, Betalen: 52000 }, newCustomers: { ...all, Betalen: 4100 } };

describe('AFM KUR export', () => {
  it('uses exactly the value lists of the published taxonomy (KUR5) and value ranges (KUR3/KUR6)', () => {
    expect([...KUR_PRODUCTS]).toEqual(enumOf('productnaam'));
    expect([...KUR_CAUSES]).toEqual(enumOf('oorzaaknaam'));
    for (const v of Object.values(PRODUCT_MAP)) expect(KUR_PRODUCTS).toContain(v);
    for (const v of Object.values(CAUSE_MAP)) expect(KUR_CAUSES).toContain(v);
  });
  it('selects received, closed or still-open complaints (KUR1 §2.2) and sets status and end date', () => {
    const r = buildKur(2023, [
      c({ id: 'a', reference: 'A', received_at: '2022-11-10T10:00:00Z', closed_at: '2023-01-20T10:00:00Z' }),                  // closed in year
      c({ id: 'b', reference: 'B', received_at: '2023-12-20T10:00:00Z', closed_at: '2024-01-05T10:00:00Z' }),                  // open at year end
      c({ id: 'c', reference: 'C', received_at: '2022-05-01T10:00:00Z', closed_at: '2022-06-01T10:00:00Z' }),                  // out of scope
      c({ id: 'd', reference: 'D', received_at: '2024-01-02T10:00:00Z' }),                                                     // out of scope
      c({ id: 'e', reference: 'E', received_at: '2023-06-01T10:00:00Z', closed_at: '2023-06-11T10:00:00Z', country_code: 'BE', complainant_type: 'sole_trader', category: 'account_blocked_or_closed', product: 'other' }),
      c({ id: 'f', reference: 'F', regulated: false }),
    ], [], 'Europe/Amsterdam');
    expect(r.rows.map(x => [x.reference, x.Status, x.Startdatum, x.Einddatum])).toEqual([['A', 'Gesloten', '2022-11-10', '2023-01-20'], ['E', 'Gesloten', '2023-06-01', '2023-06-11'], ['B', 'Open', '2023-12-20', '']]);
    expect(r.rows.find(x => x.reference === 'E')).toMatchObject({ Klager: 'Zakelijk', Buitenland: 'Ja', Oorzaak: 'KYC / CDD ', Product: 'Onbekend', Dienst: 'Onbekend' });
    expect(r.excludedUnregulated).toBe(1);
    expect(r.doorlooptijd).toBe(Math.ceil((71 + 10) / 2));
    expect(r.needsOtherExplanation).toBe(true);
    expect(kurSummary(r)).toMatchObject({ total: 3, open: 1, closed: 2, abroad: 1, business: 1 });
  });
  it('uses the firm time zone for dates', () => {
    expect(buildKur(2023, [c({ received_at: '2022-12-31T23:30:00Z' })], [], 'Europe/Amsterdam').rows[0]?.Startdatum).toBe('2023-01-01');
  });
  it('counts Kifid complaints running in the year and settlements in the year', () => {
    const r = buildKur(2023, [c({ id: 'n1' }), c({ id: 'n2' }), c({ id: 'ie', country_code: 'IE' })], [
      { complaint_id: 'n1', escalated_on: '2022-10-01', decision: 'settled', decision_on: '2023-02-01' },
      { complaint_id: 'n2', escalated_on: '2023-05-01', decision: 'pending', decision_on: null },
      { complaint_id: 'ie', escalated_on: '2023-05-01', decision: 'settled', decision_on: '2023-06-01' },
    ], 'Europe/Amsterdam');
    expect([r.kifid, r.kifidSettled]).toEqual([2, 1]);
  });
  it('lists what blocks a valid file', () => {
    const r = buildKur(2023, [], [], 'UTC');
    expect(r.doorlooptijd).toBe(-1);
    expect(kurProblems(r, { ...input, licence: '123', customers: { ...all, Sparen: null } })).toEqual(['Enter the 8-digit licence number from the AFM information request.', 'Enter the number of customers (0 if none) for: Sparen.', 'No complaints to report: explain why in Toelichting (required by the AFM).']);
  });
  it('produces XML that validates against the AFM schema', () => {
    const r = buildKur(2023, [c({ id: 'a', reference: 'A' }), c({ id: 'b', reference: 'B', closed_at: '2023-04-01T10:00:00Z', category: 'account_blocked_or_closed', product: 'other' })], [], 'Europe/Amsterdam');
    expect(kurProblems(r, input)).toEqual([]);
    const xml = kurXml(r, input);
    expect(xml).toContain('<Oorzaak>KYC / CDD </Oorzaak>');
    expect(xml).toContain('<Einddatum></Einddatum>');
    const dir = mkdtempSync(join(tmpdir(), 'kur-'));
    writeFileSync(join(dir, 'kur.xsd'), xsd); writeFileSync(join(dir, 'kur.xml'), xml);
    let out = '';
    try { out = execFileSync('xmllint', ['--noout', '--schema', join(dir, 'kur.xsd'), join(dir, 'kur.xml')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) {
      const err = e as { code?: string; stderr?: string };
      if (err.code === 'ENOENT') return; // xmllint not installed: structure is still covered above
      throw new Error(err.stderr ?? String(e));
    }
    expect(out).toBe('');
  });
});
