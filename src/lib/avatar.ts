/** Up to two initials: first + last word of a name, or the first two letters of an email's local part. */
export function initialsOf(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return '?';
  if (clean.includes('@')) return (clean.split('@')[0] ?? '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';
  const words = clean.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
  if (words.length === 0) return '?';
  const first = [...(words[0] ?? '')][0] ?? '';
  const last = words.length > 1 ? [...(words[words.length - 1] ?? '')][0] ?? '' : '';
  return (first + last).toLocaleUpperCase();
}

export const AVATAR_TONES = [
  'bg-teal-100 text-teal-900 dark:bg-teal-900/60 dark:text-teal-100',
  'bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-100',
  'bg-violet-100 text-violet-900 dark:bg-violet-900/60 dark:text-violet-100',
  'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100',
  'bg-rose-100 text-rose-900 dark:bg-rose-900/60 dark:text-rose-100',
  'bg-lime-100 text-lime-900 dark:bg-lime-900/60 dark:text-lime-100',
] as const;

/** Stable colour per user id, so a person keeps the same colour on every page. */
export function avatarTone(seed: string | null | undefined): string {
  let h = 0;
  for (const ch of seed ?? '') h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length] ?? AVATAR_TONES[0];
}
