import type { JiraAttachment } from '../../../jira-oidc-helpers/jira';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadReportFile } from './useReportFile';

const attachment = (id: string, filename: string, created = '2026-12-01T10:00:00.000+0000'): JiraAttachment => ({
  id,
  filename,
  created,
});

const sources = (attachments: JiraAttachment[], { key }: { key?: string } = { key: 'RPT-7' }) => ({
  workItemKey: vi.fn(async () => key),
  fetchJiraIssueAttachments: vi.fn(async () => attachments),
  fetchAttachmentContent: vi.fn(async (id: string) => `<p>file ${id}</p>`),
});

describe('loadReportFile', () => {
  it("downloads the newest report.html on the report's work item", async () => {
    const deps = sources([
      attachment('1', 'report.html', '2026-12-01T10:00:00.000+0000'),
      attachment('2', 'report.html', '2026-12-04T10:00:00.000+0000'),
      attachment('3', 'notes.txt', '2026-12-05T10:00:00.000+0000'),
    ]);

    const file = await loadReportFile(deps, 'report-id');

    expect(deps.workItemKey).toHaveBeenCalledWith('report-id');
    expect(deps.fetchJiraIssueAttachments).toHaveBeenCalledWith('RPT-7');
    expect(deps.fetchAttachmentContent).toHaveBeenCalledWith('2');
    expect(file).toMatchObject({ kind: 'ready', issueKey: 'RPT-7', html: '<p>file 2</p>', attachment: { id: '2' } });
  });

  it('says so when the work item has no report.html, without downloading anything', async () => {
    const deps = sources([attachment('1', 'report.draft.html')]);

    expect(await loadReportFile(deps, 'report-id')).toEqual({ kind: 'no-file', issueKey: 'RPT-7' });
    expect(deps.fetchAttachmentContent).not.toHaveBeenCalled();
  });

  it('says so when the report has no work item (legacy storage)', async () => {
    const deps = sources([], {});

    expect(await loadReportFile(deps, 'report-id')).toEqual({ kind: 'no-work-item' });
    expect(await loadReportFile({ ...deps, workItemKey: undefined }, 'report-id')).toEqual({ kind: 'no-work-item' });
    expect(deps.fetchJiraIssueAttachments).not.toHaveBeenCalled();
  });
});

// The host posts raw issues to the frame, so they must survive the structured clone `postMessage`
// does — no functions, no class instances. The sample data is the loaders' output, field-translated.
describe('raw issues', () => {
  it('can be posted to a frame', () => {
    const path = resolve(__dirname, '../../../../public/examples/bitovi-training.json');
    const issues = JSON.parse(readFileSync(path, 'utf8'));

    expect(issues.length).toBeGreaterThan(0);
    expect(structuredClone(issues)).toEqual(issues);
  });
});
