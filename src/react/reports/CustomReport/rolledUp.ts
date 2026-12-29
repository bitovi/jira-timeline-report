import type { DerivedIssue } from '../../../jira/derived/derive';
import type { NormalizeIssueConfig } from '../../../jira/normalized/normalize';
import type { JiraIssue } from '../../../jira/shared/types';
import type { WithRollups } from '../../../jira/rolledup-and-rolledback/rollup-and-rollback';
import type { ReportContext, RolledUpItem } from '../../../report-sdk/types';

import { deriveIssue } from '../../../jira/derived/derive';
import { normalizeIssue } from '../../../jira/normalized/normalize';
import { rollupAndRollback } from '../../../jira/rolledup-and-rolledback/rollup-and-rollback';
import { calculateReportStatuses } from '../../../jira/rolledup/work-status/work-status';

/** The calendar day as the app shows it (local time), in the same `YYYY-MM-DD` form as Jira's own date fields. */
const toDay = (date: Date | null | undefined): string | null => {
  if (!date || Number.isNaN(date.getTime())) return null;
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/**
 * What a custom report receives as `data.rolledUp` (spec/045 rolled-up-data.md): the raw issues it is sent, run through
 * the same steps as the built-in reports (`timeline-report-view-model.js`).
 *
 * Calculated from the raw issues rather than read from the view model, so the two always match, the "Report on" level
 * a custom report doesn't have can't trim it, and `report-sdk dev` gives the same numbers from Node. The output is our
 * own small shape: the pipeline's objects hold raw issues and last period's copies, and reports would come to depend
 * on their internals.
 */
export function rollUpForReport(
  issues: unknown[],
  config: Partial<NormalizeIssueConfig>,
  { rollupLevels, compareTo, roundTo }: Pick<ReportContext, 'rollupLevels' | 'compareTo' | 'roundTo'>,
): RolledUpItem[] {
  const when = new Date(compareTo);
  const derived = (issues as JiraIssue[]).map((issue) => deriveIssue(normalizeIssue(issue, config), config as object));
  const rolledUp = rollupAndRollback(derived, config, rollupLevels, when);
  // @ts-expect-error rollupAndRollback's output type doesn't spell out what work-status needs (as in runtime.ts).
  const withStatuses = calculateReportStatuses(rolledUp, when, roundTo);

  return withStatuses.map((item) => {
    // Levels never include 'Release' here, so every item is an issue.
    const issue = item as typeof item & DerivedIssue & WithRollups;
    const { rollup } = issue.rollupStatuses;
    return {
      key: issue.key,
      type: issue.type,
      summary: issue.summary,
      hierarchyLevel: issue.hierarchyLevel,
      parentKey: issue.parentKey ?? null,
      childKeys: [...issue.reportingHierarchy.childKeys],
      team: issue.team.name,
      start: toDay(rollup.start),
      due: toDay(rollup.due),
      lastPeriod: rollup.lastPeriod
        ? { start: toDay(rollup.lastPeriod.start), due: toDay(rollup.lastPeriod.due) }
        : null,
      status: rollup.status ?? 'unknown',
      statusReason: rollup.statusFrom?.message ?? null,
      completedWorkingDays: issue.completionRollup.completedWorkingDays,
      totalWorkingDays: issue.completionRollup.totalWorkingDays,
    };
  });
}
