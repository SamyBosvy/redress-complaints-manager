import { describe, expect, it } from 'vitest';
import { AVATAR_TONES, avatarTone, initialsOf } from './avatar';

describe('initialsOf', () => {
  it('uses first and last name', () => {
    expect(initialsOf('Aoife Byrne')).toBe('AB');
    expect(initialsOf('Pieter de Vries')).toBe('PV');
    expect(initialsOf('  marta  ')).toBe('M');
  });
  it('handles accents, emails and empty values', () => {
    expect(initialsOf('Tomás Ó Súilleabháin')).toBe('TS');
    expect(initialsOf('élodie.martin@example.com')).toBe('ÉL');
    expect(initialsOf('')).toBe('?');
    expect(initialsOf(null)).toBe('?');
    expect(initialsOf('— —')).toBe('?');
  });
});

describe('avatarTone', () => {
  it('is stable per id and always a known tone', () => {
    expect(avatarTone('user-1')).toBe(avatarTone('user-1'));
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', '']) expect(AVATAR_TONES).toContain(avatarTone(id));
  });
  it('spreads ids across colours', () => {
    const used = new Set(Array.from({ length: 30 }, (_, i) => avatarTone(`member-${i}`)));
    expect(used.size).toBeGreaterThan(3);
  });
});
