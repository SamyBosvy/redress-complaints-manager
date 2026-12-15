import { describe, expect, it } from 'vitest';
import { appNavigation } from './app-navigation';
import type { AppRole } from './org';

describe('app shell navigation visibility', () => {
  const cases: [AppRole, string[][]][] = [
    ['org_admin', [['My day', 'Queue', 'Workload', 'Triage', 'New complaint', 'QA review', 'Ombudsman cases'], ['Reports', 'Root causes', 'Remediation', 'AI activity', 'Audit log'], ['Templates', 'Public form', 'Privacy & data', 'Settings']]],
    ['complaints_manager', [['My day', 'Queue', 'Workload', 'Triage', 'New complaint', 'QA review', 'Ombudsman cases'], ['Reports', 'Root causes', 'Remediation', 'AI activity', 'Audit log'], ['Templates', 'Settings']]],
    ['agent', [['My day', 'Queue', 'Triage', 'New complaint', 'QA review', 'Ombudsman cases'], ['Templates']]],
    ['qa_reviewer', [['My day', 'Queue', 'Workload', 'Triage', 'New complaint', 'QA review'], ['Templates']]],
    ['read_only', [['My day', 'Queue', 'Workload', 'QA review', 'Ombudsman cases'], ['Reports', 'Root causes', 'Remediation', 'AI activity', 'Audit log']]],
  ];
  it.each(cases)('keeps existing links and exposes role-scoped QA analytics for %s', (role, expected) => {
    expect(appNavigation(role).map(group => group.links.map(link => link.label))).toEqual(expected);
  });
  it('groups admin links under Work, Insight and Admin in order', () => {
    expect(appNavigation('org_admin').map(group => group.label)).toEqual(['Work', 'Insight', 'Admin']);
  });
  it('hides empty groups', () => {
    expect(appNavigation('agent').map(group => group.label)).toEqual(['Work', 'Admin']);
    expect(appNavigation('read_only').map(group => group.label)).toEqual(['Work', 'Insight']);
    expect(appNavigation(null).map(group => group.label)).toEqual(['Work']);
  });
});