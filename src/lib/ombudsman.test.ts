// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { fileBlockers, fileChecklist, fileState, safeFileName, settlementWindow, sha256Hex, suggestReferral } from './ombudsman';
import { caseFilePdf, caseFileZip, type CaseFileData } from './ombudsman-file';

const font = { normal: readFileSync('public/fonts/privacy-sans.ttf').toString('base64'), bold: readFileSync('public/fonts/privacy-sans-bold.ttf').toString('base64') };

describe('ombudsman triage and dates', () => {
  it('suggests whether the firm has had its chance to answer', () => {
    const base = { holding_sent_at: null, final_due: '2026-12-20', extended_due: '2027-01-20' };
    expect(suggestReferral({ ...base, status: 'final_response_sent' }, '2026-12-08').type).toBe('ready');
    expect(suggestReferral({ ...base, status: 'under_investigation' }, '2026-12-08').type).toBe('premature');
    expect(suggestReferral({ ...base, status: 'under_investigation' }, '2026-12-21').type).toBe('ready');
    expect(suggestReferral({ ...base, status: 'holding_response_sent', holding_sent_at: '2026-12-01T00:00:00Z' }, '2026-12-21').type).toBe('premature');
  });
  it('shows the case file against the ombudsman\'s date', () => {
    const o = { stage: 'investigation', file_sent_on: null };
    expect(fileState({ ...o, file_due: null }, '2026-12-08').label).toBe('No file date yet');
    expect(fileState({ ...o, file_due: '2026-12-10' }, '2026-12-08')).toEqual({ label: 'File due in 2 days', tone: 'warning' });
    expect(fileState({ ...o, file_due: '2026-12-08' }, '2026-12-08').label).toBe('File due today');
    expect(fileState({ ...o, file_due: '2026-12-05' }, '2026-12-08').label).toBe('File overdue by 3 days');
    expect(fileState({ ...o, file_due: '2026-12-05', file_sent_on: '2026-12-06' }, '2026-12-08')).toEqual({ label: 'File sent late', tone: 'destructive' });
  });
  it('FOS only: 14-day proactive settlement window from the move to investigation', () => {
    expect(settlementWindow('Financial Ombudsman Service', '2026-12-01', '2026-12-08')).toEqual({ ends: '2026-12-15', open: true, daysLeft: 7 });
    expect(settlementWindow('Financial Ombudsman Service', '2026-11-01', '2026-12-08')?.open).toBe(false);
    expect(settlementWindow('Financial Services and Pensions Ombudsman', '2026-12-01', '2026-12-08')).toBeNull();
    expect(settlementWindow('Financial Ombudsman Service', null, '2026-12-08')).toBeNull();
  });
  it('checklist blocks a file without a position summary, final response, correspondence or redress on an upheld case', () => {
    const ok = { positionSummary: 'x'.repeat(200), finalSent: true, ackSent: true, correspondence: 1, firmDocuments: 1, outcome: 'upheld', redressRecorded: true, notesIncluded: true };
    expect(fileBlockers(fileChecklist(ok))).toEqual([]);
    expect(fileBlockers(fileChecklist({ ...ok, positionSummary: 'short', finalSent: false, correspondence: 0, redressRecorded: false })).map(i => i.label)).toEqual(['Position summary', 'Final response letter', 'Customer correspondence attached', 'Redress recorded']);
    expect(fileBlockers(fileChecklist({ ...ok, outcome: 'not_upheld', redressRecorded: false, firmDocuments: 0, ackSent: false }))).toEqual([]);
  });
});

describe('ombudsman case file', () => {
  const data: CaseFileData = {
    firm: 'Northwind Payments EMI', generatedAt: '08 Dec 2026, 23:00', generatedBy: 'Aoife Byrne',
    ombudsman: { body: 'Financial Ombudsman Service', reference: 'FOS-26-4418377', receivedOn: '2026-11-18', fileDue: '2026-12-10', stage: 'Investigation' },
    complaint: { reference: 'RDR-2026-000040', customer: 'Emily Carter', country: 'United Kingdom', product: 'Card', category: 'Fraud or scam', channel: 'Email', received: '01 Nov 2026', status: 'Escalated to ADR', outcome: 'not upheld', redress: 'None recorded', summary: 'Scam payments of £1,200.', wanted: 'Refund', handler: 'Tomás Walsh' },
    positionSummary: 'We accept the warning was generic. Réponse: été, Łódź.', chronology: [{ at: '01 Nov 2026, 10:00', who: 'Tomás Walsh', what: 'created' }],
    letters: [{ kind: 'final not upheld', status: 'sent', sentAt: '2026-11-10T10:00:00Z', subject: 'Our final response', body: 'Dear [name]…' }], disputes: [], support: null,
    attachments: [{ name: 'bank statement.pdf', category: 'firm document', uploadedAt: '2026-11-02T10:00:00Z', sha256: 'a'.repeat(64), bytes: 2048 }],
  };
  it('builds a PDF and a zip with the PDF, numbered attachments and a readme; same input, same fingerprint', async () => {
    const pdf = new Uint8Array(caseFilePdf(data, font).output('arraybuffer'));
    expect(strFromU8(pdf.slice(0, 5))).toBe('%PDF-');
    const files = [{ name: 'bank statement.pdf', bytes: new Uint8Array([1, 2, 3]) }];
    const zip = caseFileZip(pdf, data, files);
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(['FOS-26-4418377 RDR-2026-000040 business file.pdf', 'README.txt', 'attachments/01 bank statement.pdf']);
    expect(await sha256Hex(caseFileZip(pdf, data, files))).toBe(await sha256Hex(zip));
  });
  it('makes file names safe', () => {
    expect(safeFileName('../../etc/passwd')).not.toContain('/');
    expect(safeFileName('Relevé café.pdf')).toBe('Relevé café.pdf');
  });
});
