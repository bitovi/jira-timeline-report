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
import { saveConfig, type Project, type ReportConfig } from './project';

/** What the app's Sources panel saves for a custom report; it fills in every other setting with its defaults. */
export function queryParamsFor(config: ReportConfig): string {
  const params = new URLSearchParams({
    jql: config.jql,
    loadChildren: String(Boolean(config.loadChildren)),
    childJQL: config.childJql ?? '',
    primaryReportType: 'custom',
  });
  return params.toString();
}

export interface Published {
  reportId: string;
  issueKey: string;
  attachmentId: string;
  created: boolean;
  file: string;
}

export async function publish(project: Project, log: (line: string) => void = console.log): Promise<Published> {
  const { config } = project;
  if (!config.space?.project || !config.space?.issueType) {
    throw new Error(
      'Set "space": { "project": "<KEY>", "issueType": "<type>" } in report.config.json: the Reports space chosen in ' +
        'Status Reports → Settings → Storage.',
    );
  }

  const built = await buildReport(project);
  log(formatResult(built.check));
  if (!built.check.ok) throw new Error('Not published: fix the errors above first.');
  const file = writeReport(project, built.html);

  const connection = await connectJira(project.env);
  const backend = createSpaceReportsBackend(connection.jira as never, {
    spaceName: config.space.project,
    spaceType: config.space.issueType,
  });

  const existing = config.reportId ? (await backend.readAll())[config.reportId] : undefined;
  if (config.reportId && !existing) {
    log(`report-sdk: no saved report ${config.reportId} in ${config.space.project}; creating a new one.`);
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
  const issueKey = await backend.workItemKey?.(report.id);
  if (!issueKey) throw new Error(`Saved the report, but couldn't find its work item in ${config.space.project}.`);

  const attachment = await uploadReportHtml(connection, issueKey, built.html);
  if (config.reportId !== report.id) saveConfig(project, { reportId: report.id });

  return { reportId: report.id, issueKey, attachmentId: attachment.id, created: !existing, file };
}
