import { useEffect, useState } from 'react';
import { DateInput } from '@/components/date-input';
import { cn } from '@/lib/utils';

/** "9:5", "0905" or "09.05" as HH:mm on the 24-hour clock; null when it is not a time. */
export function parseTime(text: string): string | null {
  const m = /^\s*(\d{1,2})(?:[:.h\s](\d{1,2})|(\d{2}))?\s*$/i.exec(text);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? m[3] ?? 0);
  return h > 23 || min > 59 ? null : `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Date and time in the firm's time zone: dd/mm/yyyy and a 24-hour time, whatever the browser's language. The value is "YYYY-MM-DDTHH:mm" (see firmLocalToIso). */
export function DateTimeInput({ value, onChange, max, required, disabled, className, timeLabel = 'Time' }: { value: string; onChange: (value: string) => void; max?: string | undefined; required?: boolean; disabled?: boolean; className?: string; timeLabel?: string }) {
  const [day = '', time = ''] = value.split('T');
  const [text, setText] = useState(time);
  useEffect(() => { setText(time); }, [time]);
  const join = (d: string, t: string) => onChange(d ? `${d}T${t || '00:00'}` : '');
  return <div className={cn('flex min-w-0 items-center gap-2', className)}>
    <DateInput className="min-w-0 flex-1" value={day} max={max?.slice(0, 10)} required={required} disabled={disabled} onChange={e => join(e.target.value, parseTime(text) ?? time)} />
    <input aria-label={timeLabel} inputMode="numeric" autoComplete="off" placeholder="hh:mm" maxLength={5} disabled={disabled} value={text}
      onChange={e => { setText(e.target.value); if (/^\d{2}:\d{2}$/.test(e.target.value)) { const t = parseTime(e.target.value); if (t) join(day, t); } }}
      onBlur={() => { const t = parseTime(text); if (t && t !== time) join(day, t); setText(t ?? time); }}
      className="h-9 w-[4.75rem] shrink-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm tabular shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50" />
  </div>;
}
