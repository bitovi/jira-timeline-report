import type { Report } from '../../jira/reports/fetcher';
import { createDraftPublisher } from './publish';

const id = '0b8f3b0e-5a55-4a0c-9a53-6f3f6f0c8d11';
const draft = { config: { id, name: 'Late', jql: 'type = Epic', loadChildren: false, fields: [] }, code: 'draw()' };

const setup = (stored: Report[] = [], usesSpace = true) => {
  const upsert = vi.fn(async (_report: Report) => {});
  const uploadAttachment = vi.fn(async (_key: string, _name: string, _content: Blob) => {});
  const publisher = createDraftPublisher({
    // Like Jira's search: never lists what was just written.
    backend: {
      readAll: async () => Object.fromEntries(stored.map((r) => [r.id, r])),
      upsert,
      workItemKey: async () => 'RPT-1',
    },
    usesReportsSpace: () => usesSpace,
    uploadAttachment,
    readAccountId: async () => 'me',
    shellUrl: 'https://app.example/report-kit/shell.js',
  });
  return { publisher, upsert, uploadAttachment };
};

describe('createDraftPublisher', () => {
  it('creates the saved report, then attaches report.html', async () => {
    const { publisher, upsert, uploadAttachment } = setup();

    expect(await publisher.publish(draft)).toEqual({ issueKey: 'RPT-1', created: true });
    expect(upsert.mock.calls[0][0]).toMatchObject({ id, name: 'Late', ownerId: 'me' });
    expect(uploadAttachment.mock.calls[0].slice(0, 2)).toEqual(['RPT-1', 'report.html']);
  });

  it('updates the same report when published again, keeping its owner', async () => {
    const stored = { id, name: 'Old', ownerId: 'someone', queryParams: 'primaryReportType=custom' };
    const { publisher, upsert } = setup([stored]);

    expect((await publisher.publish(draft)).created).toBe(false);
    expect(upsert.mock.calls[0][0]).toMatchObject({ id, name: 'Late', ownerId: 'someone' });
  });

  it('a retry after a failed upload updates the report it created', async () => {
    const { publisher, uploadAttachment } = setup();
    uploadAttachment.mockRejectedValueOnce(new Error('HTTP status code: 403'));

    await expect(publisher.publish(draft)).rejects.toThrow('Saved RPT-1, but attaching report.html failed');
    expect((await publisher.publish(draft)).created).toBe(false);
  });

  it('writes nothing without a Reports space, or over another kind of report', async () => {
    const legacy = setup([], false);
    await expect(legacy.publisher.publish(draft)).rejects.toThrow('need a Reports space');
    expect(legacy.upsert).not.toHaveBeenCalled();

    const other = setup([{ id, name: 'Roadmap', queryParams: 'primaryReportType=start-due' }]);
    await expect(other.publisher.publish(draft)).rejects.toThrow("isn't a custom report");
    expect(other.upsert).not.toHaveBeenCalled();
  });
});
