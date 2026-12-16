/**
 * Rolls each item's Jira status category up through the reporting hierarchy, so "Color by: Jira
 * status" can compare an item's own status with its children's. See
 * spec/047-status-timing-mismatch/proposal-b.md.
 **/
import {
  rollupGroupedHierarchy,
  groupIssuesByHierarchyLevelOrType,
  zipRollupDataOntoGroupedData,
  IssueOrRelease,
  isDerivedIssue,
} from '../rollup';

export type WorkState = 'done' | 'inprogress' | 'todo';

/** A direct child, with enough detail for the tooltip to list it. */
export type WorkStateChild = {
  key: string;
  summary: string;
  type: string;
  url?: string;
  state: WorkState | null;
};

export type WorkStateRollup = {
  /** The item's own Jira status category. `null` for releases, which have no status. */
  own: WorkState | null;
  /** The children's combined state (each child's `state` includes its own children). `null` without children. */
  children: WorkState | null;
  /** The item and everything under it. `null` only for a release with no issues. */
  state: WorkState | null;
  childStates: WorkStateChild[];
};

export type WithWorkState = { workState: WorkStateRollup };

/** null or unknown status categories count as To Do. */
export function getOwnWorkState(statusCategory: string | null | undefined): WorkState {
  if (statusCategory === 'Done') return 'done';
  if (statusCategory === 'In Progress') return 'inprogress';
  return 'todo';
}

/** Done if all are Done, To Do if all are To Do, otherwise In Progress. `null` when there's nothing to combine. */
export function combineWorkStates(states: Array<WorkState | null | undefined>): WorkState | null {
  const present = states.filter((state): state is WorkState => state != null);
  if (!present.length) return null;
  if (present.every((state) => state === 'done')) return 'done';
  if (present.every((state) => state === 'todo')) return 'todo';
  return 'inprogress';
}

export function createWorkStateRollup(issueOrRelease: IssueOrRelease, children: WorkStateChild[]): WorkStateRollup {
  const own = isDerivedIssue(issueOrRelease) ? getOwnWorkState(issueOrRelease.statusCategory) : null;
  const childrenState = combineWorkStates(children.map((child) => child.state));
  return {
    own,
    children: childrenState,
    state: combineWorkStates([own, childrenState]),
    childStates: children,
  };
}

type WorkStateRollupData = { child: WorkStateChild; rollup: WorkStateRollup };

export function rollupWorkStates<T>(
  issuesOrReleases: IssueOrRelease<T>[],
  rollupTimingLevelsAndCalculations: Array<{ type: string; hierarchyLevel?: number }>,
): IssueOrRelease<T & WithWorkState>[] {
  const groupedIssues = groupIssuesByHierarchyLevelOrType(issuesOrReleases, rollupTimingLevelsAndCalculations);
  const rolledUp = rollupGroupedHierarchy<T, {}, WorkStateRollupData>(groupedIssues, {
    createRollupDataFromParentAndChild(issueOrRelease, children) {
      const rollup = createWorkStateRollup(
        issueOrRelease,
        children.map(({ child }) => child),
      );
      return {
        rollup,
        child: {
          key: issueOrRelease.key,
          summary: issueOrRelease.summary,
          type: issueOrRelease.type,
          url: isDerivedIssue(issueOrRelease) ? issueOrRelease.url : undefined,
          state: rollup.state,
        },
      };
    },
  });

  return zipRollupDataOntoGroupedData<T, {}, WorkStateRollupData, T & WithWorkState>(
    groupedIssues,
    rolledUp,
    (item, values) => ({ ...item, workState: values.rollup }),
  ).flat();
}
