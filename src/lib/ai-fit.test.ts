import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { cut, fitLines, fitOptText, fitText, firstN } from './ai-fit';
describe('ai-fit', () => {
  it('cuts long text with an ellipsis and keeps short text', () => {
    expect(cut('  hello  ', 10)).toBe('hello');
    expect(cut('abcdefghijkl', 6)).toBe('abcde…');
    expect(cut('abcdefghijkl', 6).length).toBe(6);
  });
  it('required text still rejects empty, optional allows it', () => {
    expect(() => fitText(10).parse('   ')).toThrow();
    expect(fitOptText(10).parse('  ')).toBe('');
  });
  it('lines drop blanks and extras instead of failing', () => {
    const lines = Array.from({ length: 12 }, (_, i) => `line ${i}`);
    expect(fitLines(8, 300).parse([...lines, '', '  '])).toEqual(lines.slice(0, 8));
    expect(fitLines(2, 5).parse(['abcdefgh', 'ok'])).toEqual(['abcd…', 'ok']);
  });
  it('firstN keeps validating each item', () => {
    expect(firstN(z.number(), 2).parse([1, 2, 3])).toEqual([1, 2]);
    expect(() => firstN(z.number(), 2).parse(['x'])).toThrow();
  });
});
