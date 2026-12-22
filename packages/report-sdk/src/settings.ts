/**
 * The theme, team settings and rollup levels `dev` uses, so a report sees the same data as in the app.
 *
 * Read-only. The web app's settings come from its configuration work item. A site that only uses the Jira (Forge) app
 * keeps them in Forge storage, which a token can't read: the app's defaults stand in, and `note` says so.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createConfigurationIssueStorage } from '../../../src/jira/storage/index.web';
import { defaultTheme, getTheme, type Theme } from '../../../src/jira/theme/fetcher';
import type { RollupLevelAndCalculation } from '../../../src/jira/shared/types';
import type { NormalizeIssueConfig } from '../../../src/jira/normalized/normalize';
import { withServerDefaults } from '../../../src/jira/normalized/with-server-defaults';
import type { AllTeamData, WorkerReportContext, WorkerReportData } from '../../../src/report-sdk/types';
import { buildReportContext } from '../../../src/react/reports/CustomReport/reportContext';
import { buildReportTheme } from '../../../src/react/reports/CustomReport/reportTheme';
import { rollUpForReport } from '../../../src/react/reports/CustomReport/rolledUp';
import {
  createFullyInheritedConfig,
  getAllTeamData,
} from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/team-configuration';
import { createNormalizeConfiguration } from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/shared/normalize';
import { simplifyIssueHierarchy } from '../../../src/stateful-data/jira-data-requests.js';
import { getTimingLevels, type IssueType } from '../../../src/utils/timing/helpers';
import type { JiraHelpers } from './jira';

export interface ReportSettings {
  theme: Theme;
  teamData: AllTeamData;
  rollupLevels: RollupLevelAndCalculation[];
  /** Why these may differ from the app's; absent when they are the site's saved ones. */
  note?: string;
}

const levelKeys = (hierarchy: IssueType[]) => hierarchy.map(({ hierarchyLevel }) => hierarchyLevel.toString());

/** The app's default Timing settings: a report's own are part of its saved report, which `dev` doesn't open. */
const defaultLevels = (hierarchy: IssueType[]): RollupLevelAndCalculation[] =>
  getTimingLevels(hierarchy, {}).map(({ type, hierarchyLevel, calculations }) => ({
    type,
    hierarchyLevel,
    calculation: calculations.find(({ selected }) => selected)!.calculation as RollupLevelAndCalculation['calculation'],
  }));

export async function loadSettings(jira: JiraHelpers): Promise<ReportSettings> {
  const [fields, types] = await Promise.all([jira.fetchJiraFields(), jira.fetchIssueTypes()]);
  const hierarchy = simplifyIssueHierarchy(types) as IssueType[];

  let theme = defaultTheme;
  let saved = {} as AllTeamData;
  let note: string | undefined;
  try {
    const storage = createConfigurationIssueStorage(() => true)(jira);
    if (await storage.storageInitialized()) {
      [theme, saved] = [await getTheme(storage), await getAllTeamData(storage, levelKeys(hierarchy))];
    } else {
      note =
        "Using default team settings and theme: this token can't see the web app's settings on this site. (The Jira " +
        "app's own settings can't be read with a token.) Rolled-up numbers can differ from the app's.";
    }
  } catch (error) {
    note = `Using default team settings and theme: couldn't read this site's (${(error as Error).message}).`;
  }

  return {
    theme,
    teamData: createFullyInheritedConfig(saved, fields as never, levelKeys(hierarchy)),
    rollupLevels: defaultLevels(hierarchy),
    note,
  };
}

const sample = (name: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../public/examples/${name}`, import.meta.url)), 'utf8'));

/** Default settings for the sample issues. */
export function sampleSettings(): ReportSettings {
  const hierarchy = simplifyIssueHierarchy(sample('bitovi-training-issue-types.json')) as IssueType[];
  return {
    theme: defaultTheme,
    teamData: createFullyInheritedConfig(
      {} as AllTeamData,
      sample('bitovi-training-fields.json'),
      levelKeys(hierarchy),
    ),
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
