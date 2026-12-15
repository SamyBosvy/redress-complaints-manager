/** Shared display formatting: money with ISO code, plurals and enum labels. */
export function money(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;
}
/** Turn a raw enum value such as "not_complaint" or "fees and charges" into "Not complaint" / "Fees and charges". */
export function enumLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const text = value.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
