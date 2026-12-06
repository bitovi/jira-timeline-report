import type { JiraAttachment } from '../../../jira-oidc-helpers/jira';

import { useSuspenseQuery } from '@tanstack/react-query';

import { useJira } from '../../services/jira';
import { useReportsBackend } from '../../services/reports/useReportsBackend';
import { pickReportAttachment } from '../../../report-sdk/host';

export type ReportFile =
  /** The report isn't stored in a work item of its own (legacy storage, or not found). */
  | { kind: 'no-work-item' }
  /** The work item has no attachment named `report.html`. */
  | { kind: 'no-file'; issueKey: string }
  | { kind: 'ready'; issueKey: string; attachment: JiraAttachment; html: string };

export const customReportKeys = {
  all: ['custom-report'] as const,
  file: (reportId: string) => [...customReportKeys.all, 'file', reportId] as const,
};

export interface ReportFileSources {
  workItemKey?: (reportId: string) => Promise<string | undefined>;
  fetchJiraIssueAttachments: (issueKey: string) => Promise<JiraAttachment[]>;
  fetchAttachmentContent: (attachmentId: string) => Promise<string>;
}

/** Saved report → its work item → the newest `report.html` on it → that file's text. */
export async function loadReportFile(sources: ReportFileSources, reportId: string): Promise<ReportFile> {
  const issueKey = await sources.workItemKey?.(reportId);
  if (!issueKey) return { kind: 'no-work-item' };

  const attachment = pickReportAttachment(await sources.fetchJiraIssueAttachments(issueKey));
  if (!attachment) return { kind: 'no-file', issueKey };

  const html = await sources.fetchAttachmentContent(attachment.id);
  return { kind: 'ready', issueKey, attachment, html };
}

/**
 * The `report.html` a saved report runs: the newest one attached to the report's work item
 * (spec/045-vibe-coded-reports). Fetched as the viewer, so Jira's permissions decide who can see it.
 */
export const useReportFile = (reportId: string): ReportFile => {
  const jira = useJira();
  const backend = useReportsBackend();

  const { data } = useSuspenseQuery({
    queryKey: customReportKeys.file(reportId),
    queryFn: () =>
      loadReportFile(
        {
          workItemKey: backend.workItemKey,
          fetchJiraIssueAttachments: jira.fetchJiraIssueAttachments,
          fetchAttachmentContent: jira.fetchAttachmentContent,
        },
        reportId,
      ),
  });

  return data;
};
