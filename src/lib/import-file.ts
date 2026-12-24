import type { CellObject } from 'xlsx';
import { checkImportSize } from './import';

/** Calendar day (yyyy-mm-dd) of an Excel day number. Excel counts a 29 Feb 1900 that never existed, hence the two start days. */
export function excelDay(serial: number, date1904 = false): string {
  const days = Math.floor(serial);
  const start = date1904 ? Date.UTC(1904, 0, 1) : days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const date = new Date(start + days * 86400000);
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : '';
}

export async function readImportFile(file: File) {
  checkImportSize(file.size, 0);
  let grid: unknown[][];
  let detail: string;
  if (/\.csv$/i.test(file.name)) {
    const { default: Papa } = await import('papaparse');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new Error('Save the CSV as UTF-8 and try again.'); }
    const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy', preview: 5002 });
    if (parsed.errors.length) throw new Error(`CSV could not be read: ${parsed.errors[0]?.message}`);
    grid = parsed.data;
    detail = `UTF-8${bom ? ' with BOM' : ''} · delimiter ${parsed.meta.delimiter === '\t' ? 'tab' : parsed.meta.delimiter}`;
  } else if (/\.xlsx$/i.test(file.name)) {
    const XLSX = await import('xlsx');
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, cellNF: true, sheetRows: 5002 });
    const name = book.SheetNames[0];
    const sheet = name ? book.Sheets[name] : undefined;
    if (!sheet) throw new Error('The workbook has no first sheet.');
    const range = sheet['!fullref'] ?? sheet['!ref'];
    if (range) checkImportSize(file.size, XLSX.utils.decode_range(range).e.r);
    // Excel stores dates as day numbers without a time zone: convert them here, never through a JavaScript Date in local time.
    const date1904 = !!book.Workbook?.WBProps?.date1904;
    for (const [address, value] of Object.entries(sheet)) {
      const item = value as CellObject;
      if (address.startsWith('!') || item.t !== 'n' || typeof item.v !== 'number' || item.v < 1 || !item.z || !XLSX.SSF.is_date(item.z)) continue;
      const day = excelDay(item.v, date1904);
      if (day) sheet[address] = { t: 's', v: day };
    }
    grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: false, raw: true });
    detail = `First sheet: ${name}`;
  } else throw new Error('Choose a .csv or .xlsx file.');
  checkImportSize(file.size, Math.max(0, grid.length - 1));
  const cell = (value: unknown) => String(value ?? '');
  const headers = (grid[0] ?? []).map((value, i) => cell(value).trim() || `Column ${i + 1}`);
  if (!headers.length || grid.length < 2) throw new Error('The file needs a header and at least one data row.');
  if (new Set(headers).size !== headers.length) throw new Error('Column headers must be unique. Rename duplicate headers and try again.');
  const rows = grid.slice(1).map(row => Object.fromEntries(headers.map((header, i) => [header, cell(row[i])])));
  return { headers, rows, detail };
}