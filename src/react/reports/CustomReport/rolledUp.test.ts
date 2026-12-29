import sampleIssues from '../../../examples/bitovi-training.json';
import { defaultTheme } from '../../../jira/theme/fetcher';
import { buildReportTheme } from './reportTheme';
import { rollUpForReport } from './rolledUp';

const LEVELS = [
  { type: 'Epic', hierarchyLevel: 1, calculation: 'widestRange' as const },
  { type: 'Story', hierarchyLevel: 0, calculation: 'parentOnly' as const },
];
const SETTINGS = { rollupLevels: LEVELS, compareTo: '2026-06-01T00:00:00.000Z', roundTo: 'day' };

const issue = (key: string, level: number, fields: Record<string, unknown> = {}, changelog: unknown[] = []) => ({
  id: key,
  key,
  fields: {
    Summary: `Summary of ${key}`,
    'Issue Type': { name: level ? 'Epic' : 'Story', hierarchyLevel: level },
    Status: { name: 'In Progress', statusCategory: { name: 'In Progress' } },
    Created: '2026-01-01T00:00:00.000Z',
    'Fix versions': [],
    ...fields,
  },
  changelog,
});

const parent = { Parent: { key: 'A-1' } };
const tree = () => [
  issue('A-1', 1),
  issue('A-2', 0, { ...parent, 'Start date': '2099-01-05', 'Due date': '2099-01-20' }),
  issue('A-3', 0, { ...parent, 'Start date': '2099-02-01', 'Due date': '2099-03-10' }),
];

describe('rollUpForReport', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));

  it("gives a parent its children's dates, as plain days, linked by key", () => {
    const [epic, ...stories] = rollUpForReport(tree(), {}, SETTINGS).sort((a, b) => a.key.localeCompare(b.key));

    expect(epic).toMatchObject({
      key: 'A-1',
      type: 'Epic',
      hierarchyLevel: 1,
      parentKey: null,
      childKeys: ['A-2', 'A-3'],
      start: '2099-01-05',
      due: '2099-03-10',
    });
    expect(stories.map(({ parentKey }) => parentKey)).toEqual(['A-1', 'A-1']);
    expect(epic.totalWorkingDays).toBeGreaterThan(0);
  });

  it("follows the team settings' date fields", () => {
    const config = { getDueDate: ({ fields }: any) => fields['Target end'] ?? null };
    const [item] = rollUpForReport([issue('A-1', 0, { 'Target end': '2099-05-01' })], config, SETTINGS);

    expect(item.due).toBe('2099-05-01');
  });

  it('says an issue is new when it did not exist at the compare-to date', () => {
    const created = { Created: '2026-07-01T00:00:00.000Z', 'Start date': '2099-01-05', 'Due date': '2099-01-20' };
    const [item] = rollUpForReport([issue('A-1', 0, created)], {}, SETTINGS);

    expect(item).toMatchObject({ status: 'new', lastPeriod: null });
  });

  it('sends only the documented fields, as plain JSON: no raw issues or app internals', () => {
    const items = rollUpForReport(sampleIssues, {}, { ...SETTINGS, compareTo: '2024-09-01T00:00:00.000Z' });

    expect(items.length).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(items))).toEqual(items);
    expect(Object.keys(items[0]).sort()).toEqual(
      [
        'key',
        'type',
        'summary',
        'hierarchyLevel',
        'parentKey',
        'childKeys',
        'team',
        'start',
        'due',
        'lastPeriod',
        'status',
        'statusReason',
        'completedWorkingDays',
        'totalWorkingDays',
      ].sort(),
    );
  });
});

describe('buildReportTheme', () => {
  it('has a readable color pair for every status with a color, by the names rolledUp uses', () => {
    const theme = buildReportTheme(defaultTheme);

    expect(Object.keys(theme).sort()).toEqual(
      ['ahead', 'behind', 'blocked', 'complete', 'new', 'notstarted', 'ontrack', 'warning'].sort(),
    );
    expect(theme.complete.background).toBe('#22A06B');
    expect(theme.complete.text).toMatch(/^#(0{6}|f{6})$/);
  });
});
