import { describe, expect, it, vi } from 'vitest';

import { assertSameSite, lookUpReportsSpace, resolveReportsSpace, siteHost } from './reports-space';

const SPACE = { project: 'REPORTS', issueType: 'Task' };

const jiraWith = (store: unknown) =>
  ({
    fetchJiraIssuesWithJQLWithNamedFields: async () =>
      store === undefined
        ? []
        : [
            {
              id: '1',
              fields: {
                Summary: 'config',
                Description: {
                  content: [{ type: 'codeBlock', content: [{ type: 'text', text: JSON.stringify(store) }] }],
                },
              },
            },
          ],
  }) as never;

describe('lookUpReportsSpace', () => {
  it("reads the web app's setting from the configuration work item", async () => {
    const pointer = { kind: 'space', spaceName: 'REPORTS', spaceType: 'Task' };
    expect(await lookUpReportsSpace(jiraWith({ 'reports-storage-config': pointer }))).toEqual(SPACE);
  });

  it.each([
    ['no configuration work item', undefined],
    ['no setting', {}],
    ['legacy storage', { 'reports-storage-config': { kind: 'legacy' } }],
  ])('finds nothing with %s', async (_name, store) => {
    expect(await lookUpReportsSpace(jiraWith(store))).toBeUndefined();
  });
});

describe('resolveReportsSpace', () => {
  it("uses the site's space without an override", async () => {
    expect(await resolveReportsSpace(undefined, async () => SPACE, vi.fn())).toEqual(SPACE);
  });

  it('stops, saying how to set one, when there is none or the lookup fails', async () => {
    await expect(resolveReportsSpace(undefined, async () => undefined, vi.fn())).rejects.toThrow(/Settings → Storage/);
    const failing = async () => Promise.reject(new Error('403'));
    await expect(resolveReportsSpace(undefined, failing, vi.fn())).rejects.toThrow(/403.*"space"/);
  });

  it('uses the override when the lookup finds nothing or fails', async () => {
    const log = vi.fn();
    expect(await resolveReportsSpace(SPACE, async () => undefined, log)).toEqual(SPACE);
    expect(await resolveReportsSpace(SPACE, async () => Promise.reject(new Error('403')), log)).toEqual(SPACE);
    expect(log).not.toHaveBeenCalled();
  });

  it('warns when the override is not the space the web app reads', async () => {
    const log = vi.fn();
    const other = { project: 'OTHER', issueType: 'Task' };
    expect(await resolveReportsSpace(other, async () => SPACE, log)).toEqual(other);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/warning.*OTHER \/ Task.*REPORTS \/ Task/));
  });

  it('refuses half an override', async () => {
    const half = { project: 'REPORTS', issueType: '' };
    await expect(resolveReportsSpace(half, async () => SPACE, vi.fn())).rejects.toThrow(/both/);
  });
});

describe('assertSameSite', () => {
  it('refuses to publish a saved report to another site', () => {
    const config = { reportId: 'r1', reportSite: 'acme.atlassian.net' };
    expect(() => assertSameSite(config, 'other.atlassian.net')).toThrow(/acme\.atlassian\.net.*other\.atlassian\.net/);
    expect(() => assertSameSite(config, 'https://Acme.atlassian.net/')).not.toThrow();
  });

  it('allows a first publish, and a config from before the site was saved', () => {
    expect(() => assertSameSite({}, 'acme.atlassian.net')).not.toThrow();
    expect(() => assertSameSite({ reportId: 'r1' }, 'acme.atlassian.net')).not.toThrow();
  });

  it('normalizes sites', () => {
    expect(siteHost(' https://Acme.atlassian.net/jira ')).toBe('acme.atlassian.net');
  });
});
