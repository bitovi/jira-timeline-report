import type { JiraAttachment } from '../../jira-oidc-helpers/jira';

import { pickReportAttachment } from './attachments';

const attachment = (id: string, filename: string, created: string): JiraAttachment => ({ id, filename, created });

describe('pickReportAttachment', () => {
  it('runs the newest report.html', () => {
    const picked = pickReportAttachment([
      attachment('1', 'report.html', '2026-12-01T10:00:00.000+0000'),
      attachment('2', 'report.html', '2026-12-03T10:00:00.000+0000'),
      attachment('3', 'report.html', '2026-12-02T10:00:00.000+0000'),
    ]);

    expect(picked?.id).toBe('2');
  });

  it('ignores every other file name, drafts included', () => {
    const picked = pickReportAttachment([
      attachment('1', 'report.html', '2026-12-01T10:00:00.000+0000'),
      attachment('2', 'report.draft.html', '2026-12-05T10:00:00.000+0000'),
      attachment('3', 'Report.html', '2026-12-05T10:00:00.000+0000'),
    ]);

    expect(picked?.id).toBe('1');
  });

  it('breaks a tie on created by the highest id', () => {
    const created = '2026-12-01T10:00:00.000+0000';
    const picked = pickReportAttachment([
      attachment('9', 'report.html', created),
      attachment('10', 'report.html', created),
    ]);

    expect(picked?.id).toBe('10');
  });

  it('finds nothing when there is no report.html', () => {
    expect(pickReportAttachment([attachment('1', 'notes.txt', '2026-12-01T10:00:00.000+0000')])).toBeUndefined();
    expect(pickReportAttachment([])).toBeUndefined();
  });
});
