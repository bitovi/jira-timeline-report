import { describe, expect, it } from 'vitest';

import { queryParamsFor } from './saved-report';

describe('queryParamsFor', () => {
  it('saves a custom report with its JQL and children settings', () => {
    const params = new URLSearchParams(queryParamsFor({ name: 'R', jql: 'project = IMP', loadChildren: true }));
    expect(Object.fromEntries(params)).toEqual({
      jql: 'project = IMP',
      loadChildren: 'true',
      childJQL: '',
      primaryReportType: 'custom',
    });
  });

  it("asks the app for the report's extra fields, as JSON like the app's other list settings", () => {
    const params = new URLSearchParams(queryParamsFor({ name: 'R', jql: 'x', fields: ['Assignee', 'Target start'] }));
    expect(JSON.parse(params.get('customReportFields')!)).toEqual(['Assignee', 'Target start']);
  });
});
