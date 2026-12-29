import type { RollupLevelAndCalculation } from '../../../jira/shared/types';
import {
  REPORT_CONTEXT_VERSION,
  type AllTeamData,
  type ReportTheme,
  type WorkerReportContext,
} from '../../../report-sdk/types';

/** Fifteen days, `compareTo`'s default in route data. */
const DEFAULT_COMPARE_TO_SECONDS = 15 * 24 * 60 * 60;

export interface ReportContextSources {
  rollupLevels: RollupLevelAndCalculation[] | undefined;
  roundTo: string | undefined;
  /** Route data's `compareTo`: how far back to compare, in seconds. */
  compareToSeconds: number | undefined;
  baseUrl: string;
  teamData: AllTeamData;
  theme: ReportTheme;
  now?: Date;
}

/**
 * The context a worker report receives with its issues (spec/045 § 0 row 7): the report's settings as plain JSON,
 * with a `version`. Copied through JSON so no CanJS observable or other live object crosses `postMessage`.
 */
export function buildReportContext({
  rollupLevels,
  roundTo,
  compareToSeconds,
  baseUrl,
  teamData,
  theme,
  now = new Date(),
}: ReportContextSources): WorkerReportContext {
  const seconds = Number.isFinite(compareToSeconds) ? Number(compareToSeconds) : DEFAULT_COMPARE_TO_SECONDS;
  return {
    version: REPORT_CONTEXT_VERSION,
    rollupLevels: JSON.parse(JSON.stringify(rollupLevels ?? [])),
    roundTo: roundTo || 'day',
    compareTo: new Date(now.getTime() - seconds * 1000).toISOString(),
    baseUrl,
    teamData: JSON.parse(JSON.stringify(teamData)),
    theme,
  };
}
