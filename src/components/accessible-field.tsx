import { useId, type ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { FieldContext, FieldErrorContext } from '@/lib/field-context';

/** Associate labels with nested native and Radix controls, including paired amount/currency fields. */
export function AccessibleField({ label, children, error }: { label: string; children: ReactNode; error?: string | undefined }) {
  const id = useId();
  return <FieldContext.Provider value={id}><FieldErrorContext.Provider value={!!error}><div className="min-w-0 space-y-1.5 [&>button:has(+select)]:mb-0"><Label id={`${id}-label`} htmlFor={id}>{label}</Label>{children}{error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}</div></FieldErrorContext.Provider></FieldContext.Provider>;
}