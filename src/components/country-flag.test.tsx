import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CountryBadge, hasFlag } from './country-flag';

describe('country badge', () => {
  it('draws flags for the main countries and falls back to the code', () => {
    for (const c of ['IE', 'FR', 'PL', 'NL', 'ES']) expect(hasFlag(c)).toBe(true);
    expect(hasFlag('MT')).toBe(false);
    expect(renderToStaticMarkup(<CountryBadge code="MT" />)).not.toContain('<svg');
  });
  it('shows code, language and an accessible name', () => {
    const html = renderToStaticMarkup(<CountryBadge code="ES" language="es" />);
    expect(html).toContain('<svg'); expect(html).toContain('>ES<'); expect(html).toContain('>es<');
    expect(html).toContain('Spain, letters in Spanish');
  });
  it('renders nothing without a country', () => { expect(renderToStaticMarkup(<CountryBadge code={null} />)).toBe(''); });
});
