/**
 * Publishes a draft from the browser, as the signed-in user: creates or updates its saved report in the Reports space,
 * then attaches the file. The app reads both exactly as it reads any custom report.
 */
import type { ReportsBackend } from '../../jira/reports/backend';
import type { Report } from '../../jira/reports/fetcher';
import { REPORT_FILENAME } from '../host/attachments';
import { customReportQueryParams, draftToHtml, type Draft } from './file';

export interface DraftPublisherDeps {
  backend: Pick<ReportsBackend, 'readAll' | 'upsert' | 'workItemKey'>;
  /** Whether saved reports have work items to attach to. Asked after `readAll`, which waits for the setting. */
  usesReportsSpace: () => boolean;
  uploadAttachment: (issueKey: string, filename: string, content: Blob) => Promise<unknown>;
  readAccountId: () => Promise<string | undefined>;
  shellUrl: string;
}

export interface PublishedDraft {
  issueKey: string;
  created: boolean;
}

const isCustom = (report: Report) => new URLSearchParams(report.queryParams).get('primaryReportType') === 'custom';

export function createDraftPublisher(deps: DraftPublisherDeps) {
  /**
   * Saved in this tab. Jira's search takes a few seconds to list a new work item, so without this, publishing again
   * right away, or retrying a failed upload, would create a second one.
   */
  const saved = new Map<string, Report>();

  const find = async (id: string): Promise<Report | undefined> => saved.get(id) ?? (await deps.backend.readAll())[id];

  return {
    find,
    async publish(draft: Draft): Promise<PublishedDraft> {
      const { id, name } = draft.config;
      const existing = await find(id);
      if (!deps.usesReportsSpace()) {
        throw new Error('Custom reports need a Reports space. Choose one in Settings → Storage, then publish again.');
      }
      if (existing && !isCustom(existing)) {
        throw new Error(`"${existing.name}" has this report's id but isn't a custom report. Give this one a new id.`);
      }

      const ownerId = existing ? undefined : await deps.readAccountId().catch(() => undefined);
      const report: Report = {
        ...(existing ?? { id, ...(ownerId ? { ownerId } : {}) }),
        name,
        queryParams: customReportQueryParams(draft.config),
        updatedAt: new Date().toISOString(),
      };
      await deps.backend.upsert(report, { [id]: report });
      saved.set(id, report);

      const issueKey = await deps.backend.workItemKey?.(id);
      if (!issueKey) throw new Error("Saved the report, but couldn't find its work item. Try again in a few seconds.");
      const html = draftToHtml(draft, deps.shellUrl);
      try {
        await deps.uploadAttachment(issueKey, REPORT_FILENAME, new Blob([html], { type: 'text/html' }));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`Saved ${issueKey}, but attaching ${REPORT_FILENAME} failed: ${reason}. Try again.`);
      }
      return { issueKey, created: !existing };
    },
  };
}
