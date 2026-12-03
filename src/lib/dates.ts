// Shared on-screen date formats. Day: "03 Dec 2026". Date and time: "03 Dec 2026, 19:59".
// Date-only values (YYYY-MM-DD) are calendar dates and never shift with the viewer's time zone.
// Not for audit evidence exports (audit.ts) or CSV files, which keep their own exact formats.

const EMPTY = '—';
const DAY: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };

function toDate(value: string | Date): Date | null {
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDay(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return EMPTY;
  const d = toDate(value);
  if (!d) return EMPTY;
  const dateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return d.toLocaleDateString('en-GB', { ...DAY, timeZone: dateOnly ? 'UTC' : timeZone });
}

export function formatDateTime(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return EMPTY;
  const d = toDate(value);
  if (!d) return EMPTY;
  const day = d.toLocaleDateString('en-GB', { ...DAY, timeZone });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  return `${day}, ${time}`;
}

/** Plain-language age of a past timestamp: "Just now", "5 min ago", "3 hours ago", "Yesterday", "4 days ago"; older than 30 days falls back to formatDay. */
export function formatRelative(value: string | Date | null | undefined, now: Date = new Date()): string {
  if (!value) return EMPTY;
  const d = toDate(value);
  if (!d) return EMPTY;
  const seconds = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days <= 30) return `${days} days ago`;
  return formatDay(d);
}
