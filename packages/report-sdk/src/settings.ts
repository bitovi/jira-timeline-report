/**
 * The theme, team settings and rollup levels `dev` uses, so a report sees the same data as in the app.
 *
 * Read-only. The web app's settings come from its configuration work item. A site that only uses the Jira (Forge) app
 * keeps them in Forge storage, which a token can't read: the app's defaults stand in, and `note` says so.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createConfigurationIssueStorage } from '../../../src/jira/storage/index.web';
import { defaultTheme, getTheme } from '../../../src/jira/theme/fetcher';
import type { AllTeamData } from '../../../src/report-sdk/types';
import {
  createFullyInheritedConfig,
  getAllTeamData,
} from '../../../src/react/SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/team-configuration';
import { simplifyIssueHierarchy } from '../../../src/stateful-data/jira-data-requests.js';
import type { IssueType } from '../../../src/utils/timing/helpers';
import type { JiraHelpers } from './jira';
import { defaultLevels, defaultSettings, levelKeys, type ReportSettings } from './report-input';

export { buildReportInput, type ReportSettings } from './report-input';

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
export const sampleSettings = (): ReportSettings =>
  defaultSettings(sample('bitovi-training-issue-types.json'), sample('bitovi-training-fields.json'));
