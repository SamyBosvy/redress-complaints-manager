import { describe, expect, it } from 'vitest';
import { SIGNUPS_CLOSED_MESSAGE, SIGNUPS_OPEN, signupErrorMessage } from './demo';

describe('demo sign-up gate', () => {
  it('keeps public sign-ups closed', () => {
    expect(SIGNUPS_OPEN).toBe(false);
  });
  it('maps refused sign-ups to a clear message', () => {
    expect(signupErrorMessage('Database error saving new user')).toBe(SIGNUPS_CLOSED_MESSAGE);
    expect(signupErrorMessage('Signups not allowed for this instance')).toBe(SIGNUPS_CLOSED_MESSAGE);
    expect(signupErrorMessage('ERROR: Sign-ups are closed')).toBe(SIGNUPS_CLOSED_MESSAGE);
  });
  it('passes other errors through', () => {
    expect(signupErrorMessage('Password should be at least 8 characters')).toBe('Password should be at least 8 characters');
    expect(signupErrorMessage(undefined)).toBe('Sign-up failed');
  });
});
