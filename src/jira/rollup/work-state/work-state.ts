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
import { workType as workTypes, WorkType } from '../../derived/work-status/work-status';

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
  /**
   * Issue keys per work type for this item's work-type lanes, counting every loaded descendant
   * whether or not it has dates (the timing lanes only count dated issues). Falls back to the item
   * itself when nothing under it has a work type, as the timing lanes do.
   */
  workTypeIssueKeys: WorkTypeIssueKeys;
};

export type WorkTypeIssueKeys = Partial<Record<WorkType, string[]>>;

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

function ownWorkType(issueOrRelease: IssueOrRelease): WorkType | undefined {
  return isDerivedIssue(issueOrRelease) ? (issueOrRelease.derivedStatus?.workType ?? undefined) : undefined;
}

function mergeWorkTypeIssueKeys(all: WorkTypeIssueKeys[]): WorkTypeIssueKeys {
  const merged: WorkTypeIssueKeys = {};
  for (const type of workTypes) {
    const keys = [...new Set(all.flatMap((keysByType) => keysByType[type] ?? []))];
    if (keys.length) merged[type] = keys;
  }
  return merged;
}

export function createWorkStateRollup(
  issueOrRelease: IssueOrRelease,
  children: WorkStateChild[],
  childWorkTypeIssueKeys: WorkTypeIssueKeys[] = [],
): WorkStateRollup {
  const own = isDerivedIssue(issueOrRelease) ? getOwnWorkState(issueOrRelease.statusCategory) : null;
  const childrenState = combineWorkStates(children.map((child) => child.state));
  const fromChildren = mergeWorkTypeIssueKeys(childWorkTypeIssueKeys);
  const type = ownWorkType(issueOrRelease);
  const workTypeIssueKeys = Object.keys(fromChildren).length || !type ? fromChildren : { [type]: [issueOrRelease.key] };
  return {
    own,
    children: childrenState,
    state: combineWorkStates([own, childrenState]),
    childStates: children,
    workTypeIssueKeys,
  };
}

type WorkStateRollupData = {
  child: WorkStateChild;
  rollup: WorkStateRollup;
  /** This item and everything under it, per work type — what its parent's lanes count. */
  combinedWorkTypeIssueKeys: WorkTypeIssueKeys;
};

export function rollupWorkStates<T>(
  issuesOrReleases: IssueOrRelease<T>[],
  rollupTimingLevelsAndCalculations: Array<{ type: string; hierarchyLevel?: number }>,
): IssueOrRelease<T & WithWorkState>[] {
  const groupedIssues = groupIssuesByHierarchyLevelOrType(issuesOrReleases, rollupTimingLevelsAndCalculations);
  const rolledUp = rollupGroupedHierarchy<T, {}, WorkStateRollupData>(groupedIssues, {
    createRollupDataFromParentAndChild(issueOrRelease, children) {
      const childKeys = children.map(({ combinedWorkTypeIssueKeys }) => combinedWorkTypeIssueKeys);
      const rollup = createWorkStateRollup(
        issueOrRelease,
        children.map(({ child }) => child),
        childKeys,
      );
      const type = ownWorkType(issueOrRelease);
      return {
        rollup,
        combinedWorkTypeIssueKeys: mergeWorkTypeIssueKeys([...childKeys, type ? { [type]: [issueOrRelease.key] } : {}]),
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
