/**
 * `publish`: build, refuse on check errors, then create or update the saved report in the Reports space and attach
 * the new `report.html` (author-harness.md). The saved report's work item is written by the app's own backend
 * (`createSpaceReportsBackend`), so the app reads it exactly like one it saved itself.
 */
import { randomUUID } from 'node:crypto';

import { createSpaceReportsBackend } from '../../../src/jira/reports/backend/space';
import type { Report } from '../../../src/jira/reports/fetcher';
import { buildReport, writeReport } from './build';
import { formatResult } from './check';
import { connectJira, uploadReportHtml } from './jira';
import { saveConfig, type Project } from './project';
import { assertSameSite, lookUpReportsSpace, resolveReportsSpace, siteHost } from './reports-space';
import { queryParamsFor } from './saved-report';

export interface Published {
  reportId: string;
  issueKey: string;
  attachmentId: string;
  created: boolean;
  file: string;
}

export async function publish(project: Project, log: (line: string) => void = console.log): Promise<Published> {
  const { config } = project;
  if (project.env.JIRA_SITE) assertSameSite(config, project.env.JIRA_SITE);

  const built = await buildReport(project);
  log(formatResult(built.check));
  if (!built.check.ok) throw new Error('Not published: fix the errors above first.');
  const file = writeReport(project, built.html);

  const connection = await connectJira(project.env);
  const space = await resolveReportsSpace(config.space, () => lookUpReportsSpace(connection.jira), log);
  const backend = createSpaceReportsBackend(connection.jira as never, {
    spaceName: space.project,
    spaceType: space.issueType,
  });

  const existing = config.reportId ? (await backend.readAll())[config.reportId] : undefined;
  if (config.reportId && !existing) {
    // A config from before `reportSite` was saved: the id may belong to another site, so don't replace it.
    if (!config.reportSite) {
      throw new Error(
        `No saved report ${config.reportId} in ${space.project} on ${siteHost(connection.siteUrl)}. If it's on another ` +
          'site, change JIRA_SITE; to create a new report here, remove "reportId" from report.config.json.',
      );
    }
    log(`report-sdk: no saved report ${config.reportId} in ${space.project}; creating a new one.`);
  }
  const now = new Date().toISOString();
  const report: Report = existing
    ? { ...existing, name: config.name, queryParams: queryParamsFor(config), updatedAt: now }
    : {
        id: randomUUID(),
        name: config.name,
        queryParams: queryParamsFor(config),
        // Unknown for a scoped token without read:jira-user; the app then uses the work item's creator.
        ...(connection.me ? { ownerId: connection.me.accountId } : {}),
        updatedAt: now,
      };
  await backend.upsert(report, { [report.id]: report });
  // Saved as soon as the work item exists, so a retry after a failed upload reuses it.
  const reportSite = siteHost(connection.siteUrl);
  if (config.reportId !== report.id || config.reportSite !== reportSite) {
    saveConfig(project, { reportId: report.id, reportSite });
  }

  const issueKey = await backend.workItemKey?.(report.id);
  if (!issueKey) throw new Error(`Saved the report, but couldn't find its work item in ${space.project}.`);

  const attachment = await uploadReportHtml(connection, issueKey, built.html);

  return { reportId: report.id, issueKey, attachmentId: attachment.id, created: !existing, file };
}
