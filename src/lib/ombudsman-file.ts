// Ombudsman case file (upgrade 32): one PDF (cover, index, position summary, complaint, chronology, letters,
// payment disputes, attachment list with SHA-256) plus the original attachments, in one zip.
import { jsPDF } from 'jspdf';
import { strToU8, zipSync } from 'fflate';
import { embedPdfFont, PDF_FONT, type PdfFonts } from './pdf-font';
import { formatDay, formatDateTime } from './dates';
import { safeFileName } from './ombudsman';

export type CaseFileData = {
  firm: string; generatedAt: string; generatedBy: string;
  ombudsman: { body: string; reference: string; receivedOn: string; fileDue: string | null; stage: string };
  complaint: { reference: string; customer: string; country: string; product: string; category: string; channel: string; received: string; status: string; outcome: string; redress: string; summary: string; wanted: string; handler: string };
  positionSummary: string;
  chronology: { at: string; who: string; what: string }[];
  letters: { kind: string; status: string; sentAt: string | null; subject: string; body: string }[];
  disputes: string[];
  support: string[] | null;
  attachments: { name: string; category: string; uploadedAt: string; sha256: string | null; bytes: number }[];
};

/** 312 bytes, 48 KB, 2.4 MB: never "0 KB" for a small file. */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function caseFilePdf(d: CaseFileData, fonts: PdfFonts) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  embedPdfFont(doc, fonts);
  let y = 22;
  const write = (text: string, size = 10, bold = false) => {
    doc.setFont(PDF_FONT, bold ? 'bold' : 'normal'); doc.setFontSize(size);
    for (const line of doc.splitTextToSize(text || '—', 170) as string[]) { if (y > 278) { doc.addPage(); y = 22; } doc.text(line, 20, y); y += size <= 10 ? 5 : 7; }
    y += 2;
  };
  const heading = (n: number, title: string) => { y += 4; write(`${n}. ${title}`, 13, true); };
  write(`${d.ombudsman.body}: business file`, 18, true);
  write(`Ombudsman reference: ${d.ombudsman.reference}`, 12);
  write(`Our reference: ${d.complaint.reference} · Customer: ${d.complaint.customer}`, 12);
  write(`Firm: ${d.firm}`);
  write(`Case received from the ombudsman: ${formatDay(d.ombudsman.receivedOn)}${d.ombudsman.fileDue ? ` · File requested by: ${formatDay(d.ombudsman.fileDue)}` : ''} · Stage: ${d.ombudsman.stage}`);
  write(`Prepared ${d.generatedAt} by ${d.generatedBy}. Confidential: contains personal data.`);
  y += 4; write('Contents', 12, true);
  ['Position summary', 'The complaint', 'Chronology', 'Letters to the customer', 'Payment disputes', ...(d.support ? ['Support needs'] : []), 'Attached documents'].forEach((t, i) => write(`${i + 1}. ${t}`));
  let n = 1;
  heading(n++, 'Position summary'); write(d.positionSummary);
  heading(n++, 'The complaint');
  const c = d.complaint;
  for (const [k, v] of [['Received', c.received], ['Channel', c.channel], ['Country', c.country], ['Product', c.product], ['Category', c.category], ['Handler', c.handler], ['Status', c.status], ['Outcome', c.outcome], ['Redress and goodwill', c.redress]] as const) write(`${k}: ${v}`);
  write('What the customer complained about', 10, true); write(c.summary);
  write('What the customer wanted', 10, true); write(c.wanted);
  heading(n++, 'Chronology');
  for (const e of d.chronology) write(`${e.at} · ${e.who}: ${e.what}`);
  heading(n++, 'Letters to the customer');
  if (!d.letters.length) write('No letters.');
  for (const l of d.letters) { write(`${l.kind} · ${l.status}${l.sentAt ? ` ${formatDateTime(l.sentAt)}` : ''}`, 10, true); write(l.subject); write(l.body); y += 2; }
  heading(n++, 'Payment disputes');
  if (!d.disputes.length) write('None recorded.');
  for (const x of d.disputes) write(x);
  if (d.support) { heading(n++, 'Support needs'); if (!d.support.length) write('None recorded.'); for (const x of d.support) write(x); }
  heading(n++, 'Attached documents');
  if (!d.attachments.length) write('No documents attached.');
  d.attachments.forEach((a, i) => write(`${String(i + 1).padStart(2, '0')} ${a.name} · ${a.category} · uploaded ${formatDay(a.uploadedAt)} · ${fileSize(a.bytes)}${a.sha256 ? ` · SHA-256 ${a.sha256}` : ''}`));
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont(PDF_FONT, 'normal'); doc.setFontSize(8); doc.text(`${d.ombudsman.reference} · ${d.complaint.reference} · Confidential · ${i} / ${pages}`, 20, 290); }
  return doc;
}

/** The zip: the PDF, then each attachment numbered as in section "Attached documents". */
export function caseFileZip(pdf: Uint8Array, d: Pick<CaseFileData, 'ombudsman' | 'complaint'>, files: { name: string; bytes: Uint8Array }[]) {
  const base = safeFileName(`${d.ombudsman.reference} ${d.complaint.reference}`);
  const entries: Record<string, Uint8Array> = { [`${base} business file.pdf`]: pdf };
  files.forEach((f, i) => { entries[`attachments/${String(i + 1).padStart(2, '0')} ${safeFileName(f.name)}`] = f.bytes; });
  entries['README.txt'] = strToU8(`Business file for ${d.ombudsman.body} reference ${d.ombudsman.reference} (our reference ${d.complaint.reference}).\nThe PDF lists every attachment with its SHA-256 fingerprint.\n`);
  return zipSync(entries, { mtime: new Date('2000-01-01T00:00:00Z') });
}
