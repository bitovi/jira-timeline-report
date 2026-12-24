import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { connectJira, uploadReport } from './jira';
import { CONFIG_FILE, loadProject } from './project';
import { publish } from './publish';
import { readSource } from './source';

vi.mock('./build', () => ({
  buildReport: async () => ({
    html: '<p>report</p>',
    code: '',
    modules: [],
    check: { ok: true, findings: [], packages: [], bytes: 1 },
  }),
  writeReport: () => 'dist/report.html',
}));
vi.mock('./jira', () => ({ connectJira: vi.fn(), uploadReport: vi.fn() }));

type WorkItem = { key: string; fields: { summary: string; description: unknown } };

describe('publish', () => {
  let dir: string;
  let workItems: WorkItem[];
  const savedConfig = () => JSON.parse(readFileSync(join(dir, CONFIG_FILE), 'utf8'));
  // Loads the project from disk each time, as each run of the command does.
  const run = () => publish(loadProject(dir), () => {});

  beforeEach(() => {
    vi.stubEnv('JIRA_SITE', 'acme.atlassian.net');
    dir = mkdtempSync(join(tmpdir(), 'report-sdk-publish-'));
    const config = { name: 'My report', jql: 'project = A', space: { project: 'REPORTS', issueType: 'Task' } };
    writeFileSync(join(dir, CONFIG_FILE), JSON.stringify(config));

    workItems = [];
    const jira = {
      fetchAllJiraIssuesWithJQL: async () => workItems,
      createJiraIssue: async ({ summary, description }: WorkItem['fields']) => {
        const key = `REPORTS-${workItems.length + 1}`;
        workItems.push({ key, fields: { summary, description } });
        return { id: key, key };
      },
      editJiraIssueWithNamedFields: async (key: string, fields: { Summary: string; Description: unknown }) => {
        const item = workItems.find((candidate) => candidate.key === key)!;
        item.fields = { summary: fields.Summary, description: fields.Description };
      },
    };
    vi.mocked(connectJira).mockResolvedValue({ siteUrl: 'https://acme.atlassian.net', jira } as never);
    vi.mocked(uploadReport).mockReset().mockResolvedValue({ html: 'att-1', source: 'att-2' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates the saved report once, then updates it', async () => {
    const first = await run();
    expect(first).toMatchObject({
      issueKey: 'REPORTS-1',
      attachments: { html: 'att-1', source: 'att-2' },
      created: true,
    });
    expect(savedConfig()).toMatchObject({ reportId: first.reportId, reportSite: 'acme.atlassian.net' });

    expect(await run()).toMatchObject({ reportId: first.reportId, issueKey: 'REPORTS-1', created: false });
    expect(workItems).toHaveLength(1);
  });

  it("attaches the source with the report's id, so a download updates the same report", async () => {
    const { reportId } = await run();
    const zip = vi.mocked(uploadReport).mock.calls[0][3];
    const config = JSON.parse(Buffer.from(readSource(zip).files[CONFIG_FILE]).toString('utf8'));
    expect(config).toMatchObject({ reportId, reportSite: 'acme.atlassian.net' });
  });

  it('writes nothing to Jira when the source contains the token', async () => {
    vi.stubEnv('JIRA_API_TOKEN', 'secret-token');
    writeFileSync(join(dir, 'README.md'), 'use secret-token');
    await expect(run()).rejects.toThrow('README.md contains your Jira API token');
    expect(workItems).toHaveLength(0);
    expect(uploadReport).not.toHaveBeenCalled();
  });

  it('reuses the work item when the first upload failed', async () => {
    vi.mocked(uploadReport).mockRejectedValueOnce(new Error('403'));
    await expect(run()).rejects.toThrow('403');
    expect(savedConfig()).toMatchObject({ reportId: expect.any(String), reportSite: 'acme.atlassian.net' });
    const { reportId } = savedConfig();

    expect(await run()).toMatchObject({ reportId, issueKey: 'REPORTS-1', created: false });
    expect(workItems).toHaveLength(1);
  });
});
