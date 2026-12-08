// Static WCAG 2.2 AA guards over the source: things a code review keeps missing.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : []; });
const app = files('src').filter(f => !f.includes('/ui/') && !f.endsWith('.test.tsx'));
const src = (f: string) => readFileSync(f, 'utf8');

describe('accessibility guards', () => {
  it('every icon-only button has an accessible name (4.1.2)', () => {
    const bad: string[] = [];
    for (const f of app) for (const m of src(f).matchAll(/<Button\b[^>]*size="icon"[^>]*>/g)) if (!/aria-label|aria-labelledby/.test(m[0])) bad.push(`${f}: ${m[0].slice(0, 80)}`);
    expect(bad).toEqual([]);
  });
  it('no table row is a link or button: rows hold checkboxes and links (nested interactive content)', () => {
    const bad = app.filter(f => /<tr\b[^>]*role="(link|button)"/.test(src(f)));
    expect(bad).toEqual([]);
  });
  it('small icon buttons keep a 24px target (2.5.8): no p-0.5 or p-1 on a 12–14px icon button', () => {
    const bad: string[] = [];
    for (const f of app) for (const m of src(f).matchAll(/<button\b[^>]*className="([^"]*)"[^>]*>\s*<\w+[^>]*className="[^"]*h-3(\.5)? w-3(\.5)?/g)) if (/(^|\s)p-(0\.5|1)(\s|$)/.test(m[1] ?? '')) bad.push(`${f}: ${m[0].slice(0, 90)}`);
    expect(bad).toEqual([]);
  });
  it('images have alt text (1.1.1)', () => {
    const bad: string[] = [];
    for (const f of app) for (const m of src(f).matchAll(/<img\b[^>]*>/g)) if (!/\balt=/.test(m[0])) bad.push(`${f}: ${m[0].slice(0, 80)}`);
    expect(bad).toEqual([]);
  });
  it('text is never faded with opacity below 90% on coloured chips (1.4.3)', () => {
    const bad = app.filter(f => /text-\[1[01]px\][^"]*opacity-[1-8]0|opacity-[1-8]0[^"]*text-\[1[01]px\]/.test(src(f)));
    expect(bad).toEqual([]);
  });
});
