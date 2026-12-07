import { jsPDF } from 'jspdf';
import { embedPdfFont, PDF_FONT, type PdfFonts } from './pdf-font';

// footer: firm identity + regulatory status lines (see firm-identity.ts), printed at the foot of every page.
export function letterPdf(letter: { firm: string; address?: string | null; date: string; subject: string; body: string; footer?: readonly string[] }, fontBase64: PdfFonts) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  embedPdfFont(doc, fontBase64);
  doc.setFontSize(8.5);
  const footerLines = (letter.footer ?? []).flatMap(l => doc.splitTextToSize(l, 170) as string[]);
  const footerTop = 287 - footerLines.length * 4;
  const bottom = footerLines.length ? footerTop - 8 : 280;
  let y = 20;
  const write = (text: string, width = 170) => {
    for (const line of doc.splitTextToSize(text, width) as string[]) {
      if (y > bottom) { doc.addPage(); y = 20; }
      doc.text(line, 20, y);
      y += 5.5;
    }
  };
  doc.setFontSize(11);
  doc.text(letter.date, 190, y, { align: 'right' });
  write(letter.firm, 125);
  if (letter.address?.trim()) write(letter.address, 125);
  y += 10;
  doc.setFont(PDF_FONT, 'bold');
  write(letter.subject);
  y += 5;
  doc.setFont(PDF_FONT, 'normal');
  write(letter.body);
  if (footerLines.length) {
    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setFontSize(8.5);
      doc.setDrawColor(180);
      doc.line(20, footerTop - 4.5, 190, footerTop - 4.5);
      footerLines.forEach((line, i) => doc.text(line, 20, footerTop + i * 4));
    }
  }
  return doc;
}
