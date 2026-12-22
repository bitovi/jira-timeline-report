import { buildReportContext } from './reportContext';

const teamData = { __GLOBAL__: { defaults: { tracks: 2 } } } as never;
const theme = { ontrack: { background: '#1D7AFC', text: '#ffffff' } };

describe('buildReportContext', () => {
  it('builds a plain, versioned context from the report settings', () => {
    const levels = [{ type: 'Epic', hierarchyLevel: 1, calculation: 'childrenOnly' as const }];

    const context = buildReportContext({
      rollupLevels: levels,
      roundTo: 'week',
      compareToSeconds: 86_400,
      baseUrl: 'https://example.atlassian.net',
      teamData,
      theme,
      now: new Date('2026-12-14T12:00:00.000Z'),
    });

    expect(context).toEqual({
      version: 1,
      rollupLevels: levels,
      roundTo: 'week',
      compareTo: '2026-12-13T12:00:00.000Z',
      baseUrl: 'https://example.atlassian.net',
      teamData,
      theme,
    });
    expect(context.rollupLevels).not.toBe(levels);
  });

  it('falls back to safe defaults while settings load', () => {
    expect(
      buildReportContext({
        rollupLevels: undefined,
        roundTo: undefined,
        compareToSeconds: undefined,
        baseUrl: '',
        teamData,
        theme,
      }),
    ).toMatchObject({ version: 1, rollupLevels: [], roundTo: 'day', baseUrl: '' });
  });
});
