/**
 * The global the app injects into every worker report (spec/045). Don't bundle or import an SDK: call
 * `reportSdk.connectReport()`. Mirrors src/report-sdk/worker/index.ts and src/report-sdk/types.ts in Status Reports.
 */
export {};

declare global {
  /** One Jira issue as the app loads it: fields keyed by their display names ("Summary", "Status", "Start date", …). */
  interface RawIssue {
    id: string;
    key: string;
    fields: {
      Summary?: string;
      Status?: { name: string; statusCategory?: { key: string; name: string } };
      'Issue Type'?: { name: string; iconUrl?: string; hierarchyLevel?: number };
      Parent?: { key: string; fields?: { summary?: string; issuetype?: { name: string } } };
      [displayName: string]: any;
    };
    changelog?: {
      histories: { created: string; items: { field: string; fromString: string | null; toString: string | null }[] }[];
    };
  }

  /** The report's settings. Plain JSON; `version` changes only when an older report would misread it. */
  interface ReportContext {
    version: 1;
    /** The viewer's Jira site, for links: `${baseUrl}/browse/${issue.key}`. */
    baseUrl: string;
    /** "Compare to" moment, ISO string. */
    compareTo: string;
    /** "day", "week", "month", "quarter" or "halfQuarter". */
    roundTo: string;
    rollupLevels: unknown[];
  }

  interface ConnectedReport {
    /** Draw into this. What you draw is shown by the app's sandboxed frame. */
    root: Element;
    /** Called with the issues and context now (if they've arrived) and on every change. Returns an unsubscribe. */
    onIssues(listener: (issues: RawIssue[], context: ReportContext) => void): () => void;
  }

  const reportSdk: { connectReport(): ConnectedReport };
}
