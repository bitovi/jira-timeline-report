import type { JiraAttachment } from '../../jira-oidc-helpers/jira';

/** The one file name that runs. Anything else (e.g. `report.draft.html`) is a draft. */
export const REPORT_FILENAME = 'report.html';

/**
 * The attachment that runs: the newest one named exactly `report.html`, by Jira's `created`, ties
 * broken by the highest `id`. Every upload is live at once; there is no pin (spec/045 handoff §5).
 */
export function pickReportAttachment(attachments: JiraAttachment[]): JiraAttachment | undefined {
  const time = (attachment: JiraAttachment) => {
    const parsed = Date.parse(attachment.created);
    return Number.isNaN(parsed) ? -Infinity : parsed;
  };

  return attachments
    .filter((attachment) => attachment.filename === REPORT_FILENAME)
    .reduce<JiraAttachment | undefined>((newest, attachment) => {
      if (!newest) return attachment;
      const difference = time(attachment) - time(newest);
      if (difference !== 0) return difference > 0 ? attachment : newest;
      return Number(attachment.id) > Number(newest.id) ? attachment : newest;
    }, undefined);
}
