/**
 * The issues a preview shows: sample data, or live data with the server's Jira token. The same steps as report-sdk's
 * `dev`, so a report sees what it would see there and in the app.
 */
import { connectJira, loadIssues } from '../report-sdk/src/jira';
import { hasToken, type JiraEnv, type ReportConfig } from '../report-sdk/src/project';
import { SAMPLE_BASE_URL, sampleIssues } from '../report-sdk/src/sample-data';
import { buildReportInput, loadSettings, sampleSettings } from '../report-sdk/src/settings';

export function sampleData() {
  const issues = sampleIssues();
  return {
    source: 'sample' as const,
    issues,
    site: undefined,
    note: undefined,
    ...buildReportInput(issues, SAMPLE_BASE_URL, sampleSettings()),
  };
}

let connection: ReturnType<typeof connectJira> | undefined;

export async function liveData(env: JiraEnv, config: ReportConfig) {
  if (!hasToken(env)) throw new Error('This server has no Jira token.');
  connection ??= connectJira(env);
  try {
    const jira = await connection;
    const settings = await loadSettings(jira.jira);
    const loaded = await loadIssues(jira, config, settings.teamData);
    return {
      source: 'live' as const,
      issues: loaded.issues as unknown[],
      site: jira.siteUrl,
      note: settings.note,
      ...buildReportInput(loaded.issues, loaded.baseUrl, settings),
    };
  } catch (error) {
    connection = undefined;
    throw error;
  }
}

/** Display names only, never values: this is all an agent may learn about the data. */
export const fieldNames = (issues: unknown[]) =>
  [...new Set(issues.flatMap((issue) => Object.keys((issue as { fields?: object }).fields ?? {})))].sort();
