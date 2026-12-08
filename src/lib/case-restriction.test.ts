import { describe, expect, it } from 'vitest';
import { canManageRestriction, grantableMembers, restrictionReasonProblem, whoCanSee } from './case-restriction';

const members = [
  { user_id: 'lead', role: 'complaints_manager', active: true, name: 'Aoife' },
  { user_id: 'admin', role: 'org_admin', active: true, name: 'Ben' },
  { user_id: 'agent', role: 'agent', active: true, name: 'Tomás' },
  { user_id: 'agent2', role: 'agent', active: true, name: 'Dana' },
  { user_id: 'qa', role: 'qa_reviewer', active: true, name: 'Claire' },
  { user_id: 'ro', role: 'read_only', active: false, name: 'Éva' },
];

describe('case restriction', () => {
  it('only Team Leads and Org Admins manage it', () => {
    expect(['org_admin', 'complaints_manager', 'agent', 'qa_reviewer', 'read_only', null].map(canManageRestriction)).toEqual([true, true, false, false, false, false]);
  });
  it('reason length', () => {
    expect(restrictionReasonProblem('short')).toMatch(/at least 10/);
    expect(restrictionReasonProblem('Names a member of staff')).toBeNull();
    expect(restrictionReasonProblem('Audit', 5)).toBeNull();
    expect(restrictionReasonProblem('x'.repeat(501))).toMatch(/under 500/);
  });
  it('grantable people exclude automatic access, the handler, named people and inactive members', () => {
    expect(grantableMembers(members, [{ user_id: 'qa' }], 'agent').map(m => m.user_id)).toEqual(['agent2']);
  });
  it('who can see: automatic then named', () => {
    const w = whoCanSee(members, [{ user_id: 'qa' }], 'agent');
    expect(w.automatic.map(m => m.name)).toEqual(['Aoife', 'Ben', 'Tomás']);
    expect(w.named.map(m => m.name)).toEqual(['Claire']);
  });
});
