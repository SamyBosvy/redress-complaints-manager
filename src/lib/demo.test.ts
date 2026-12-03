import { describe, expect, it } from 'vitest';
import { SIGNUPS_CLOSED_MESSAGE, SIGNUPS_OPEN, signupErrorMessage } from './demo';
import { DEMO_ROLES, DEMO_ROLE_LABELS } from './demo';
import { DEMO_ACCOUNT_EMAILS } from './demo.server';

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


describe('demo access accounts', () => {
  it('offers exactly the four non-admin roles', () => {
    expect([...DEMO_ROLES].sort()).toEqual(['agent', 'complaints_manager', 'qa_reviewer', 'read_only']);
  });
  it('has a label and a distinct lowercase email for every role', () => {
    const emails = DEMO_ROLES.map(r => DEMO_ACCOUNT_EMAILS[r]);
    for (const r of DEMO_ROLES) expect(DEMO_ROLE_LABELS[r].label.length).toBeGreaterThan(0);
    for (const e of emails) expect(e).toBe(e.trim().toLowerCase());
    expect(new Set(emails).size).toBe(4);
  });
});
