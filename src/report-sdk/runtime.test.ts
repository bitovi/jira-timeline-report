import { describe, expect, it } from 'vitest';

import sampleIssues from '../examples/bitovi-training.json';
import { deriveIssue } from '../jira/derived/derive';
import { normalizeIssue } from '../jira/normalized/normalize';
import { rollupAndRollback } from '../jira/rolledup-and-rolledback/rollup-and-rollback';
import { calculateReportStatuses } from '../jira/rolledup/work-status/work-status';
import type { BridgeClient } from './bridge-client';
import { createReportRuntime, normalizeConfigFromContext } from './runtime';
import type { RawIssue, ReportContext } from './types';

const issues = sampleIssues as unknown as RawIssue[];

const context: ReportContext = {
  rollupLevels: [
    { type: 'Initiative', hierarchyLevel: 2, calculation: 'childrenOnly' },
    { type: 'Epic', hierarchyLevel: 1, calculation: 'widestRange' },
    { type: 'Story', hierarchyLevel: 0, calculation: 'parentOnly' },
  ],
  baseUrl: 'https://example.atlassian.net',
  compareTo: '2024-09-01T00:00:00.000Z',
  roundTo: 'day',
};

/** Answers like the host would, without frames. */
function fakeBridge(ctx: ReportContext): BridgeClient & { requests: unknown[] } {
  const requests: unknown[] = [];
  return {
    requests,
    request: async <T>(req: { type: string }) => {
      requests.push(req);
      if (req.type === 'getContext') return ctx as T;
      if (req.type === 'getData') return { issues } as T;
      throw new Error('unexpected ' + req.type);
    },
  };
}

describe('normalizeConfigFromContext', () => {
  it('builds issue links from the context base URL', () => {
    const config = normalizeConfigFromContext({ baseUrl: 'https://site.example' });
    expect(config.getUrl?.({ key: 'ABC-1' } as never)).toBe('https://site.example/browse/ABC-1');
  });

  it('applies team settings from plain JSON (what crosses postMessage)', () => {
    const teamData = JSON.parse(
      JSON.stringify({
        __GLOBAL__: {
          defaults: { velocityPerSprint: 33, tracks: 4, sprintLength: 10, startDateField: 'Kickoff' },
        },
      }),
    );
    const config = normalizeConfigFromContext({ baseUrl: 'x', teamData });
    const [issue] = issues;
    const opts = { getTeamKey: () => '', getHierarchyLevel: () => 0 } as never;
    expect(config.getVelocity?.(issue as never, opts)).toBe(33);
    expect(config.getParallelWorkLimit?.(issue as never, opts)).toBe(4);
  });

  it('falls back to app defaults without team data', () => {
    const config = normalizeConfigFromContext({ baseUrl: 'x' });
    expect(config.getVelocity?.(issues[0] as never)).toBe(21);
    expect(config.getParallelWorkLimit?.(issues[0] as never)).toBe(1);
  });
});

describe('createReportRuntime', () => {
  it('loadRolledUp gives the same result as running the pipeline directly', async () => {
    const bridge = fakeBridge(context);
    const runtime = createReportRuntime(bridge);

    const viaSdk = await runtime.loadRolledUp('work');

    const config = normalizeConfigFromContext(context);
    const when = new Date(context.compareTo);
    const direct = calculateReportStatuses(
      // @ts-expect-error same rollup/work-status type mismatch as the runtime
      rollupAndRollback(
        issues.map((raw) => deriveIssue(normalizeIssue(raw, config))),
        config,
        context.rollupLevels,
        when,
      ),
      when,
      context.roundTo,
    );

    expect(viaSdk).toHaveLength(issues.length);
    expect(viaSdk.map((i) => [i.key, i.rollupStatuses.rollup.status])).toEqual(
      direct.map((i) => [i.key, i.rollupStatuses.rollup.status]),
    );
    expect(bridge.requests).toEqual([{ type: 'getData', name: 'work' }, { type: 'getContext' }]);
  });

  it('passes getIssues options through as one bridge request', async () => {
    const requests: unknown[] = [];
    const runtime = createReportRuntime({
      request: async <T>(req: unknown) => (requests.push(req), { issues: [] } as T),
    });
    await runtime.getIssues('parent = X-1', { fields: ['Summary'], limit: 50 });
    expect(requests).toEqual([{ type: 'getIssues', jql: 'parent = X-1', fields: ['Summary'], limit: 50 }]);
  });
});
