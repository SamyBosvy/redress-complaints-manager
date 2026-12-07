import { describe, expect, it } from 'vitest';
import { qrDataUrl } from './account-security';

describe('authenticator QR image', () => {
  it('encodes the raw SVG so # and quotes cannot cut the image short', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path fill="#000000" d="M0 0h1v1H0z"/></svg>';
    const url = qrDataUrl(`data:image/svg+xml;utf-8,${svg}`);
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(url).not.toContain('#');
    expect(decodeURIComponent(url.split(',').slice(1).join(','))).toBe(svg);
  });
  it('leaves other image URLs alone', () => {
    expect(qrDataUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
  });
});
