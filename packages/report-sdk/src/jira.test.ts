import { afterEach, expect, it, vi } from 'vitest';

import { loadIssues, type JiraConnection } from './jira';

afterEach(() => vi.restoreAllMocks());

it('silences the loader, and nothing else, when loads overlap', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const finish: (() => void)[] = [];
  const connection = {
    siteUrl: 'https://acme.atlassian.net',
    jira: {
      fetchAllJiraIssuesWithJQLAndFetchAllChangelogUsingNamedFields: async () => {
        await new Promise<void>((resolve) => finish.push(resolve));
        console.log('[BULK] page');
        return [];
      },
      getServerInfo: async () => ({}),
    },
  } as unknown as JiraConnection;
  const load = () => loadIssues(connection, { name: 'r', jql: 'project = A' }, {} as never);

  // The first to start is the first to finish: the order that used to leave console.log muted for good.
  const first = load();
  const second = load();
  await vi.waitFor(() => expect(finish).toHaveLength(2));
  console.log('during');
  finish[0]();
  await first;
  finish[1]();
  await second;
  console.log('after');

  expect(log.mock.calls).toEqual([['during'], ['after']]);
});
