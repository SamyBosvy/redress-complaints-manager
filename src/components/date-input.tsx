import { useContext, useEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FieldContext, FieldErrorContext } from '@/lib/field-context';

/** ISO yyyy-mm-dd <-> dd/mm/yyyy, independent of the browser's locale. */
export function isoToDisplay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
export function displayToIso(text: string): string | null {
  const m = /^\s*(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4})\s*$/.exec(text);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const toDate = (iso?: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? ''); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined; };
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Custom date/time validity must also be checked by forms using noValidate. */
export function dateEntryErrors(form: HTMLFormElement | null): Record<string, string> {
  const errors: Record<string, string> = {};
  form?.querySelectorAll<HTMLInputElement>('input[data-date-entry][name]').forEach(input => {
    if (!input.disabled && input.validity.customError) errors[input.name] ??= input.validationMessage;
  });
  return errors;
}

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max'> & {
  value: string | null | undefined;
  /** Receives an event-shaped object so it drops in where a native date input was used. */
  onChange: (e: { target: { value: string } }) => void;
  min?: string | undefined;
  max?: string | undefined;
};

/** Date field that always shows dd/mm/yyyy (the UK/EU format) and stores yyyy-mm-dd. */
export function DateInput({ value, onChange, min, max, disabled, required, className, id, ...rest }: Props) {
  const [text, setText] = useState(isoToDisplay(value));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  // Inside a labelled field the date box takes the field's id, so its label and error message are announced.
  const field = useContext(FieldContext), invalid = useContext(FieldErrorContext);
  const own = id ?? (rest['aria-label'] ? undefined : field);
  useEffect(() => { setText(isoToDisplay(value)); }, [value]);
  function validity(iso: string | null, raw: string) {
    const el = ref.current; if (!el) return;
    if (raw.trim() && !iso) el.setCustomValidity('Enter a date as dd/mm/yyyy.');
    else if (iso && min && iso < min) el.setCustomValidity(`Choose ${isoToDisplay(min)} or later.`);
    else if (iso && max && iso > max) el.setCustomValidity(`Choose ${isoToDisplay(max)} or earlier.`);
    else el.setCustomValidity('');
  }
  useEffect(() => { validity(displayToIso(text), text); });
  function commit(raw: string) {
    setText(raw);
    if (!raw.trim()) { onChange({ target: { value: '' } }); return; }
    const iso = displayToIso(raw);
    validity(iso, raw);
    if (iso) onChange({ target: { value: iso } });
  }
  return <div className={cn('relative flex items-center', className)}>
    <input ref={ref} data-date-entry id={own} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${field}-error` : undefined} inputMode="numeric" autoComplete="off" placeholder="dd/mm/yyyy" disabled={disabled} required={required}
      value={text} onChange={e => commit(e.target.value)}
      className="flex h-9 w-full min-w-[9.5rem] rounded-md border border-input bg-transparent px-3 py-1 pr-9 text-sm tabular shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
      {...rest} />
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" disabled={disabled} className="absolute right-0.5 h-8 w-8" aria-label="Open calendar"><CalendarDays aria-hidden="true" className="h-4 w-4" /></Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <Calendar mode="single" weekStartsOn={1} selected={toDate(value ?? undefined)} {...((toDate(value ?? undefined) ?? toDate(max)) ? { defaultMonth: (toDate(value ?? undefined) ?? toDate(max))! } : {})}
          disabled={[...(min ? [{ before: toDate(min)! }] : []), ...(max ? [{ after: toDate(max)! }] : [])]}
          onSelect={d => { if (!d) return; const iso = toIso(d); setText(isoToDisplay(iso)); onChange({ target: { value: iso } }); setOpen(false); }} />
      </PopoverContent>
    </Popover>
  </div>;
}
