import { describe, expect, it } from 'vitest';
import { combineWorkStates, getOwnWorkState, rollupWorkStates, WithWorkState } from './work-state';
import { IssueOrRelease } from '../rollup';

const levels = [
  { type: 'Initiative', hierarchyLevel: 2 },
  { type: 'Epic', hierarchyLevel: 1 },
  { type: 'Story', hierarchyLevel: 0 },
];

const issue = (key: string, type: string, statusCategory: string | null, parentKey: string | null = null) =>
  ({
    key,
    type,
    summary: key,
    url: `https://jira/browse/${key}`,
    hierarchyLevel: levels.find((level) => level.type === type)!.hierarchyLevel,
    statusCategory,
    parentKey,
  }) as unknown as IssueOrRelease;

const byKey = (issues: IssueOrRelease<WithWorkState>[]) => Object.fromEntries(issues.map((i) => [i.key, i.workState]));

describe('getOwnWorkState', () => {
  it('maps each status category, counting null and unknown as To Do', () => {
    expect(getOwnWorkState('Done')).toBe('done');
    expect(getOwnWorkState('In Progress')).toBe('inprogress');
    expect(getOwnWorkState('To Do')).toBe('todo');
    expect(getOwnWorkState(null)).toBe('todo');
    expect(getOwnWorkState('Something else')).toBe('todo');
  });
});

describe('combineWorkStates', () => {
  it.each([
    [['done', 'done'], 'done'],
    [['todo', 'todo'], 'todo'],
    [['done', 'todo'], 'inprogress'],
    [['todo', 'inprogress'], 'inprogress'],
    [['inprogress', 'inprogress'], 'inprogress'],
    [[], null],
    [[null], null],
  ] as const)('%j → %s', (states, expected) => {
    expect(combineWorkStates([...states])).toBe(expected);
  });
});

describe('rollupWorkStates', () => {
  it('rolls own and children states up a three-level hierarchy', () => {
    const result = byKey(
      rollupWorkStates(
        [
          issue('I-1', 'Initiative', 'In Progress'),
          issue('E-1', 'Epic', 'Done', 'I-1'),
          issue('E-2', 'Epic', 'To Do', 'I-1'),
          issue('S-1', 'Story', 'Done', 'E-1'),
          issue('S-2', 'Story', 'In Progress', 'E-1'),
          issue('S-3', 'Story', null, 'E-2'),
        ],
        levels,
      ),
    );

    expect(result['S-3']).toMatchObject({ own: 'todo', children: null, state: 'todo', childStates: [] });
    expect(result['E-1']).toMatchObject({ own: 'done', children: 'inprogress', state: 'inprogress' });
    expect(result['E-2']).toMatchObject({ own: 'todo', children: 'todo', state: 'todo' });
    // E-1 counts as In Progress through its open story, so the initiative's children are mixed.
    expect(result['I-1']).toMatchObject({ own: 'inprogress', children: 'inprogress', state: 'inprogress' });
    expect(result['E-1'].childStates).toEqual([
      { key: 'S-1', summary: 'S-1', type: 'Story', url: 'https://jira/browse/S-1', state: 'done' },
      { key: 'S-2', summary: 'S-2', type: 'Story', url: 'https://jira/browse/S-2', state: 'inprogress' },
    ]);
  });

  it("gives releases their issues' combined state and no own state", () => {
    const release = (key: string) => ({ key, type: 'Release', summary: key }) as unknown as IssueOrRelease;
    const inRelease = (key: string, statusCategory: string, releaseKey: string) =>
      ({ ...issue(key, 'Epic', statusCategory), releases: [{ key: releaseKey }] }) as IssueOrRelease;

    const result = byKey(
      rollupWorkStates(
        [release('R-1'), release('R-2'), inRelease('E-1', 'Done', 'R-1'), inRelease('E-2', 'Done', 'R-1')],
        [{ type: 'Release' }, { type: 'Epic', hierarchyLevel: 1 }],
      ),
    );

    expect(result['R-1']).toMatchObject({ own: null, children: 'done', state: 'done' });
    expect(result['R-2']).toMatchObject({ own: null, children: null, state: null });
  });

  it("collects each work type's issues for lanes, whether or not they have dates", () => {
    const typed = (key: string, workType: string, parentKey: string) =>
      ({ ...issue(key, 'Story', 'To Do', parentKey), derivedStatus: { workType } }) as IssueOrRelease;
    const result = byKey(
      rollupWorkStates(
        [
          issue('I-1', 'Initiative', 'To Do'),
          issue('E-1', 'Epic', 'To Do', 'I-1'),
          typed('S-1', 'dev', 'E-1'),
          typed('S-2', 'dev', 'E-1'),
          typed('S-3', 'qa', 'E-1'),
        ],
        levels,
      ),
    );

    expect(result['E-1'].workTypeIssueKeys).toEqual({ dev: ['S-1', 'S-2'], qa: ['S-3'] });
    expect(result['I-1'].workTypeIssueKeys).toEqual({ dev: ['S-1', 'S-2'], qa: ['S-3'] });
    // A story with nothing under it falls back to its own work type, like the timing lanes.
    expect(result['S-1'].workTypeIssueKeys).toEqual({ dev: ['S-1'] });
  });
});
