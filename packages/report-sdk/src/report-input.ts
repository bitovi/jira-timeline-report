/**
 * What the app sends a report with its issues, built by the app's own code. No Node APIs: the browser preview
 * (packages/report-kit) uses it too.
 */
import { defaultTheme, type Theme } from '../../../src/jira/theme/fetcher';
import type { RollupLevelAndCalculation } from '../../../src/jira/shared/types';
import type { NormalizeIssueConfig } from '../../../src/jira/normalized/normalize';
import { withServerDefaults } from '../../../src/jira/normalized/with-server-defaults';
import type { AllTeamData, WorkerReportContext, WorkerReportData } from '../../../src/report-sdk/types';
import { buildReportContext } from '../../../src/react/reports/CustomReport/reportContext';
import { buildReportTheme } from '../../../src/react/reports/CustomReport/reportTheme';
import { rollUpForReport } from '../../../src/react/reports/CustomReport/rolledUp';
import { createFullyInheritedConfig } from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/team-configuration';
import { createNormalizeConfiguration } from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/shared/normalize';
import { simplifyIssueHierarchy } from '../../../src/stateful-data/jira-data-requests.js';
import { getTimingLevels, type IssueType } from '../../../src/utils/timing/helpers';

export interface ReportSettings {
  theme: Theme;
  teamData: AllTeamData;
  rollupLevels: RollupLevelAndCalculation[];
  /** Why these may differ from the app's; absent when they are the site's saved ones. */
  note?: string;
}

export const levelKeys = (hierarchy: IssueType[]) => hierarchy.map(({ hierarchyLevel }) => hierarchyLevel.toString());

/** The app's default Timing settings: a report's own are part of its saved report, which `dev` doesn't open. */
export const defaultLevels = (hierarchy: IssueType[]): RollupLevelAndCalculation[] =>
  getTimingLevels(hierarchy, {}).map(({ type, hierarchyLevel, calculations }) => ({
    type,
    hierarchyLevel,
    calculation: calculations.find(({ selected }) => selected)!.calculation as RollupLevelAndCalculation['calculation'],
  }));

/** The app's defaults for a site with these issue types and fields. */
export function defaultSettings(issueTypes: unknown, fields: unknown): ReportSettings {
  const hierarchy = simplifyIssueHierarchy(issueTypes as never) as IssueType[];
  return {
    theme: defaultTheme,
    teamData: createFullyInheritedConfig({} as AllTeamData, fields as never, levelKeys(hierarchy)),
    rollupLevels: defaultLevels(hierarchy),
  };
}

/** What the app sends with `issues`, built by the app's own code. */
export function buildReportInput(
  issues: unknown[],
  baseUrl: string,
  { theme, teamData, rollupLevels }: ReportSettings,
): { context: WorkerReportContext; data: WorkerReportData } {
  const context = buildReportContext({
    rollupLevels,
    roundTo: undefined,
    compareToSeconds: undefined,
    baseUrl,
    teamData,
    theme: buildReportTheme(theme),
  });
  const { fields: _fields, ...teamOptions } = createNormalizeConfiguration(teamData);
  const config = withServerDefaults({ baseUrl }, teamOptions);
  return { context, data: { rolledUp: rollUpForReport(issues, config as Partial<NormalizeIssueConfig>, context) } };
}
