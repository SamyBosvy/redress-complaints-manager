import { z } from 'zod';

/**
 * Tolerant parsers for AI output. The model is told the limits but does not always keep them; a reply
 * with one line too many or a sentence too long is still useful, so it is trimmed to fit instead of
 * being thrown away. Structure, enums and types stay strict; quotes that must match the source are not cut.
 */
export const cut = (s: string, max: number) => {
  const t = s.trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
/** Required text: trimmed, cut to max, must not be empty. */
export const fitText = (max: number) => z.string().transform(s => cut(s, max)).pipe(z.string().min(1));
/** Optional text: trimmed and cut to max; may be empty. */
export const fitOptText = (max: number) => z.string().transform(s => cut(s, max));
/** A list of lines: blanks dropped, each cut to maxLen, at most maxItems kept. */
export const fitLines = (maxItems: number, maxLen: number) =>
  z.array(z.string()).transform(a => a.map(s => cut(s, maxLen)).filter(Boolean).slice(0, maxItems));
/** Keep at most n items of an already-validated list. */
export const firstN = <T extends z.ZodTypeAny>(item: T, n: number) => z.array(item).transform(a => a.slice(0, n));
