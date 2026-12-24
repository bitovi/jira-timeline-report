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
    rollupLevels: { type: string; hierarchyLevel: number; calculation: string }[];
    /**
     * Team settings in effect: team name → hierarchy level (or "defaults") → settings. `__GLOBAL__` holds the settings
     * for teams with none of their own.
     */
    teamData?: Record<string, Record<string, Record<string, unknown>>>;
    /** The app's status colors, by `RolledUpItem.status`. There is none for "unknown". */
    theme?: Record<string, { background: string; text: string }>;
  }

  /** One issue as the app rolls it up, like the built-in reports. Dates are `YYYY-MM-DD`. */
  interface RolledUpItem {
    /** Matches the raw issue's `key`. */
    key: string;
    type: string;
    summary: string;
    hierarchyLevel: number;
    parentKey: string | null;
    childKeys: string[];
    team: string;
    start: string | null;
    due: string | null;
    /** The dates as of `context.compareTo`; null if the issue didn't exist then. */
    lastPeriod: { start: string | null; due: string | null } | null;
    /** complete, blocked, warning, behind, ahead, new, notstarted, ontrack or unknown (no dates). */
    status: string;
    statusReason: string | null;
    completedWorkingDays: number;
    /** Can be 0: check before dividing for % complete. */
    totalWorkingDays: number;
  }

  interface ConnectedReport {
    /** Draw into this. What you draw is shown by the app's sandboxed frame. */
    root: Element;
    /** Called with the issues, context and rolled-up data now (if they've arrived) and on every change. Returns an unsubscribe. */
    onIssues(
      listener: (issues: RawIssue[], context: ReportContext, data: { rolledUp: RolledUpItem[] }) => void,
    ): () => void;
  }

  const reportSdk: { connectReport(): ConnectedReport };
}
