/**
 * Public types of the custom-report SDK (spec/045). Re-exported from the app's own pipeline so custom
 * reports and built-in reports describe issues identically.
 *
 * Everything that crosses the bridge must survive `postMessage` (structured clone): plain JSON, no
 * functions. That is why the context carries team *settings*, not a ready-made normalize config —
 * the runtime rebuilds the config's functions inside the frame (`normalizeConfigFromContext`).
 */
import type { JiraIssue, RollupLevelAndCalculation } from '../jira/shared/types';
import type { AllTeamData } from '../react/SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/team-configuration/shared';

export type { JiraIssue as RawIssue, RollupLevelAndCalculation } from '../jira/shared/types';
export type { DerivedIssue } from '../jira/derived/derive';
export type { NormalizeIssueConfig } from '../jira/normalized/normalize';
export type { WithRollups } from '../jira/rolledup-and-rolledback/rollup-and-rollback';
export type { WithRollupStatus } from '../jira/rolledup/work-status/work-status';
export type { IssueOrRelease } from '../jira/rollup/rollup';
export type { AllTeamData };

/** Bumped only on a breaking change to the runtime or the bridge. */
export const SDK_VERSION = '1';

/**
 * The bridge protocol version: in every host message, and (later) in a report's file declaration.
 * A report with no file declaration speaks bridge 1 (the `issues` push), so keep supporting it.
 */
export const BRIDGE_VERSION = '1';

/** The report's settings, from the host. Plain JSON. */
export interface ReportContext {
  /** Per-level rollup calculations, from the report's saved Timing settings. */
  rollupLevels: RollupLevelAndCalculation[];
  /**
   * Team settings (fields, velocity, tracks …) in effect: every team and level, with inherited values and defaults
   * filled in. `__GLOBAL__` holds the settings for teams with none of their own. Absent → app defaults.
   */
  teamData?: AllTeamData;
  /** The app's status colors, by `RolledUpItem.status`. There is none for `unknown`. */
  theme?: ReportTheme;
  /** The Jira site's base URL, for issue links. */
  baseUrl: string;
  /** "Compare to" moment, ISO string. */
  compareTo: string;
  /** Date rounding for status comparisons: "day", "week", "month", "quarter", "halfQuarter". */
  roundTo: string;
}

/**
 * The version of the context a worker report receives. Bump it on any change an older report would misread
 * (spec/045 § 0 row 7); adding an optional field isn't one.
 */
export const REPORT_CONTEXT_VERSION = 1;

export type ReportTheme = Record<string, { background: string; text: string }>;

/**
 * One issue as the app rolls it up. A public contract, not the app's internal shape: adding a field is fine, but
 * renaming or removing one breaks published reports. Dates are `YYYY-MM-DD`, like Jira's own date fields.
 */
export interface RolledUpItem {
  /** Matches the raw issue's `key`. */
  key: string;
  type: string;
  summary: string;
  hierarchyLevel: number;
  parentKey: string | null;
  /** The loaded issues directly under this one. */
  childKeys: string[];
  team: string;
  start: string | null;
  due: string | null;
  /** The dates as of `context.compareTo`; `null` if the issue didn't exist then. */
  lastPeriod: { start: string | null; due: string | null } | null;
  /** `complete`, `blocked`, `warning`, `behind`, `ahead`, `new`, `notstarted`, `ontrack` or `unknown` (no dates). */
  status: string;
  /** Why it has that status, in words. */
  statusReason: string | null;
  completedWorkingDays: number;
  /** Can be 0: check before dividing for % complete. */
  totalWorkingDays: number;
}

/** What a worker report's `onIssues` listener receives as its third argument. */
export interface WorkerReportData {
  /** One entry per issue, calculated by the app like the built-in reports, with the site's timing and team settings. */
  rolledUp: RolledUpItem[];
}

/** What a worker report's `onIssues` listener receives as its second argument. */
export type WorkerReportContext = ReportContext & { version: typeof REPORT_CONTEXT_VERSION };

/** Requests a report may send. Anything else is refused by the host without touching Jira. */
export type BridgeRequest =
  | { type: 'getData'; name: string }
  | { type: 'getContext' }
  | { type: 'getIssues'; jql: string; fields?: string[]; limit?: number };

export type BridgeReply =
  | { id: string; ok: true; data: unknown }
  | { id: string; ok: false; error: { message: string; status?: number } };
