import { describe, expect, it } from 'vitest';
import { excelDay, readImportFile } from './import-file';
function localFile(name: string, bytes: Uint8Array) { return { name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) } as File; }
describe('local import readers', () => {
  it('detects UTF-8 BOM and semicolon CSV', async () => {
    const result = await readImportFile(localFile('test.csv', new TextEncoder().encode('\ufeffName;Summary\r\nŁukasz;Réclamation')));
    expect(result.headers).toEqual(['Name','Summary']);
    expect(result.rows).toEqual([{ Name: 'Łukasz', Summary: 'Réclamation' }]);
    expect(result.detail).toBe('UTF-8 with BOM · delimiter ;');
  });
  it('rejects invalid UTF-8', async () => { await expect(readImportFile(localFile('bad.csv', new Uint8Array([255,254,65])))).rejects.toThrow('UTF-8'); });
  it('converts Excel day numbers', () => { expect([1, 59, 61, 46180, 46180.99].map(n => excelDay(n))).toEqual(['1900-01-01', '1900-02-28', '1900-03-01', '2026-06-07', '2026-06-07']); expect(excelDay(44718, true)).toBe('2026-06-07'); });
  it.each(['Europe/Madrid', 'UTC', 'America/New_York', 'Asia/Tokyo'])('keeps Excel dates on their day in %s, and plain numbers as numbers', async zone => {
    const before = process.env['TZ']; process.env['TZ'] = zone;
    try {
      const XLSX = await import('xlsx');
      const sheet = XLSX.utils.aoa_to_sheet([['Received', 'Seen', 'Amount', 'Text']]);
      sheet['A2'] = { t: 'n', v: 46180, z: 'dd/mm/yyyy' }; sheet['B2'] = { t: 'n', v: 46180.98, z: 'yyyy-mm-dd hh:mm' }; sheet['C2'] = { t: 'n', v: 46180 }; sheet['D2'] = { t: 's', v: '07/06/2026' }; sheet['!ref'] = 'A1:D2';
      const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'One');
      const result = await readImportFile(localFile('dates.xlsx', new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }))));
      expect(result.rows).toEqual([{ Received: '2026-06-07', Seen: '2026-06-07', Amount: '46180', Text: '07/06/2026' }]);
    } finally { if (before === undefined) delete process.env['TZ']; else process.env['TZ'] = before; }
  });
  it('reads only the first Excel sheet', async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Name'],['First']]), 'One');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Name'],['Second']]), 'Two');
    const result = await readImportFile(localFile('test.xlsx', new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }))));
    expect(result.rows).toEqual([{ Name: 'First' }]);
  });
});