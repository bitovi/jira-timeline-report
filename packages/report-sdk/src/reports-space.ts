/**
 * Where `publish` saves: the site's Reports space, and whether the project's `reportId` belongs to that site.
 *
 * The web app keeps its Reports space setting in a configuration work item, which a token can read, so the lookup uses
 * the app's own storage code. The Jira (Forge) app keeps its own copy in Forge storage, which a token can't read; on a
 * site that only uses that one, `space` in report.config.json names the space.
 */
import { createConfigurationIssueStorage } from '../../../src/jira/storage/index.web';
import { readReportsStorageConfig, type ReportsStorageConfig } from '../../../src/jira/storage/reports-config';
import type { JiraHelpers } from './jira';
import type { ReportConfig } from './project';

export interface ReportsSpace {
  project: string;
  issueType: string;
}

/** `https://Acme.atlassian.net/jira` → `acme.atlassian.net` */
export const siteHost = (site: string) =>
  site
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();

/** The web app's Reports space on this site; `undefined` if it has none or the token can't see the setting. */
export async function lookUpReportsSpace(jira: JiraHelpers): Promise<ReportsSpace | undefined> {
  const storage = createConfigurationIssueStorage(() => true)(jira);
  const pointer: ReportsStorageConfig = await readReportsStorageConfig(storage);
  return pointer.kind === 'space' ? { project: pointer.spaceName, issueType: pointer.spaceType } : undefined;
}

const HOW_TO_SET =
  'Choose one in Status Reports → Settings → Storage. If this site only uses the Jira app, whose settings a token ' +
  'can\'t read, copy its choice into report.config.json: "space": { "project": "<KEY>", "issueType": "<type>" }.';

const describe = ({ project, issueType }: ReportsSpace) => `${project} / ${issueType}`;

/** The space to publish to: `space` from the config if set (warning if the web app uses another), else the site's. */
export async function resolveReportsSpace(
  override: ReportConfig['space'],
  lookUp: () => Promise<ReportsSpace | undefined>,
  log: (line: string) => void,
): Promise<ReportsSpace> {
  if (override && (!override.project || !override.issueType)) {
    throw new Error('"space" in report.config.json needs both "project" and "issueType", or leave it out.');
  }

  let found: ReportsSpace | undefined;
  try {
    found = await lookUp();
  } catch (error) {
    if (!override) {
      throw new Error(`Couldn't read this site's Reports space (${(error as Error).message}). ${HOW_TO_SET}`);
    }
  }

  if (!override) {
    if (!found) throw new Error(`Couldn't find a Reports space for this site. ${HOW_TO_SET}`);
    log(`report-sdk: publishing to the site's Reports space, ${describe(found)}.`);
    return found;
  }
  if (found && describe(found).toLowerCase() !== describe(override).toLowerCase()) {
    log(
      `report-sdk: warning: publishing to ${describe(override)} (report.config.json), but the web app on this site ` +
        `reads reports from ${describe(found)}, so it won't show this one.`,
    );
  }
  return override;
}

/** Refuses to publish a report saved on one site to another, which would replace the link to the original. */
export function assertSameSite(config: Pick<ReportConfig, 'reportId' | 'reportSite'>, site: string) {
  if (!config.reportId || !config.reportSite || siteHost(config.reportSite) === siteHost(site)) return;
  throw new Error(
    `This report was published to ${siteHost(config.reportSite)}, but JIRA_SITE is ${siteHost(site)}. Change JIRA_SITE ` +
      'back to update it. To publish a separate copy here, remove "reportId" and "reportSite" from report.config.json, ' +
      'ideally in a copy of this folder.',
  );
}
