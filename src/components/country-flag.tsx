import { COUNTRIES } from '@/lib/countries';
import { LANGUAGES } from '@/lib/complaints';
import { cn } from '@/lib/utils';

// Drawn flags (no emoji: Windows shows emoji flags as two letters) for the countries firms use most.
// Simplified stripes only; other countries show their two-letter code on its own.
type Bands = { dir: 'v' | 'h'; colors: string[]; weights?: number[] };
const FLAGS: Record<string, Bands> = {
  IE: { dir: 'v', colors: ['#169B62', '#FFFFFF', '#FF883E'] },
  FR: { dir: 'v', colors: ['#0055A4', '#FFFFFF', '#EF4135'] },
  IT: { dir: 'v', colors: ['#009246', '#FFFFFF', '#CE2B37'] },
  BE: { dir: 'v', colors: ['#000000', '#FDDA24', '#EF3340'] },
  RO: { dir: 'v', colors: ['#002B7F', '#FCD116', '#CE1126'] },
  PT: { dir: 'v', colors: ['#046A38', '#DA291C'], weights: [2, 3] },
  NL: { dir: 'h', colors: ['#AE1C28', '#FFFFFF', '#21468B'] },
  LU: { dir: 'h', colors: ['#EF3340', '#FFFFFF', '#00A3E0'] },
  DE: { dir: 'h', colors: ['#000000', '#DD0000', '#FFCE00'] },
  AT: { dir: 'h', colors: ['#C8102E', '#FFFFFF', '#C8102E'] },
  PL: { dir: 'h', colors: ['#FFFFFF', '#DC143C'] },
  ES: { dir: 'h', colors: ['#AA151B', '#F1BF00', '#AA151B'], weights: [1, 2, 1] },
  LT: { dir: 'h', colors: ['#FDB913', '#006A44', '#C1272D'] },
  EE: { dir: 'h', colors: ['#0072CE', '#000000', '#FFFFFF'] },
  BG: { dir: 'h', colors: ['#FFFFFF', '#00966E', '#D62612'] },
  HU: { dir: 'h', colors: ['#CE2939', '#FFFFFF', '#477050'] },
};

export function hasFlag(code: string | null | undefined) { return Boolean(code && FLAGS[code]); }

function Flag({ code }: { code: string }) {
  const f = FLAGS[code]!;
  const weights = f.weights ?? f.colors.map(() => 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let at = 0;
  return <svg viewBox="0 0 30 20" className="h-3 w-[18px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/15" aria-hidden="true">
    {f.colors.map((color, i) => { const size = (weights[i]! / total) * (f.dir === 'v' ? 30 : 20); const start = at; at += size;
      return f.dir === 'v' ? <rect key={i} x={start} y={0} width={size} height={20} fill={color} /> : <rect key={i} x={0} y={start} width={30} height={size} fill={color} />; })}
  </svg>;
}

/** Country flag + code, with the correspondence language when it isn't the country's usual one or always when asked. */
export function CountryBadge({ code, language, showLanguage = true, className }: { code: string | null | undefined; language?: string | null | undefined; showLanguage?: boolean; className?: string }) {
  if (!code) return null;
  const name = COUNTRIES[code] ?? code;
  const lang = language ? (LANGUAGES[language as keyof typeof LANGUAGES] ?? language) : null;
  return <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground', className)} title={lang ? `${name} · letters in ${lang}` : name}>
    {hasFlag(code) && <Flag code={code} />}
    <span className="font-medium tabular">{code}</span>
    {showLanguage && language && <span className="rounded border px-1 py-px text-[10px] font-medium uppercase leading-none">{language}</span>}
    <span className="sr-only">{name}{lang ? `, letters in ${lang}` : ''}</span>
  </span>;
}
