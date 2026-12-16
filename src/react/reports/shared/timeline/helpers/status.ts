import type { CSSProperties } from 'react';

/**
 * How reports color bars: `dates` (the rollup `status`) or `jira` (the rollup `jiraColor`). See
 * spec/047-status-timing-mismatch/proposal-b.md.
 */
export type ColorBy = 'dates' | 'jira';

/** Anything other than `'jira'` reads as `'dates'`. */
export const toColorBy = (value: unknown): ColorBy => (value === 'jira' ? 'jira' : 'dates');

/** The status key a report draws for a rollup or work-type lane in the given mode. */
export const getDrawnStatus = (
  work: { status?: string; jiraColor?: string } | null | undefined,
  colorBy: ColorBy,
): string => (colorBy === 'jira' ? (work?.jiraColor ?? work?.status) : work?.status) ?? 'unknown';

const statusToCssMap: Record<string, string> = {
  complete: 'color-text-and-bg-complete',
  ontrack: 'color-text-and-bg-ontrack',
  behind: 'color-text-and-bg-behind',
  warning: 'color-text-and-bg-warning',
  blocked: 'color-text-and-bg-blocked',
  unknown: 'color-text-and-bg-unknown',
  notstarted: 'color-text-and-bg-notstarted',
  ahead: 'color-text-and-bg-ahead',
  new: 'color-text-and-bg-new',
  'behind-last-period': 'color-text-and-bg-behind-last-period',
  'ahead-last-period': 'color-text-and-bg-ahead-last-period',
  'warning-last-period': 'color-text-and-bg-warning-last-period',
  'blocked-last-period': 'color-text-and-bg-blocked-last-period',
};

/** Map a rollup status to its CSS color class, falling back to `unknown`. */
export const getStatusColorClass = (status: string): string => statusToCssMap[status] ?? 'color-text-and-bg-unknown';

/** Human-readable labels for each rollup status, mirroring the theme's status names. */
const statusLabels: Record<string, string> = {
  complete: 'Complete',
  ontrack: 'On Track',
  behind: 'Behind',
  ahead: 'Ahead',
  warning: 'Warning',
  blocked: 'Blocked',
  new: 'New',
  notstarted: 'Not Started',
  unknown: 'Unknown',
};

/** In Jira status mode the three base colors describe Jira's status categories. */
const jiraStatusLabels: Record<string, string> = {
  complete: 'Done',
  ontrack: 'In Progress',
  notstarted: 'To Do',
};

/** Map a status key to its human-readable label for the given mode, falling back to the raw status. */
export const getStatusLabel = (status: string, colorBy: ColorBy = 'dates'): string =>
  (colorBy === 'jira' ? jiraStatusLabels[status] : undefined) ?? statusLabels[status] ?? status;

const workStateColor = { done: 'complete', inprogress: 'ontrack', todo: 'notstarted' } as const;
const STRIPED_COLORS = new Set<string>(Object.values(workStateColor));

export interface StripeSource {
  jiraColor?: string;
  childMismatch?: { children: keyof typeof workStateColor };
}

/**
 * The striped look for an item whose own Jira status disagrees with its children's: the bar's
 * color alternating with the children's. `null` when the bar stays solid — Dates mode, no
 * disagreement, or a bar whose color is an override
 * (Blocked, Warning, Behind, Ahead, New). `thin` is the tighter pattern for small shapes.
 */
export function getStripeStyle(
  work: StripeSource | null | undefined,
  colorBy: ColorBy,
  { thin = false }: { thin?: boolean } = {},
): { className: string; style: CSSProperties } | null {
  if (colorBy !== 'jira' || !work?.childMismatch || !work.jiraColor) return null;
  // Only the three base colors stripe; any override (Blocked, Warning, Behind, Ahead, New) stays solid.
  if (!STRIPED_COLORS.has(work.jiraColor)) return null;
  return {
    className: thin ? 'status-mismatch-thin' : 'status-mismatch',
    style: {
      '--mismatch-own-color': `var(--${work.jiraColor}-color)`,
      '--mismatch-children-color': `var(--${workStateColor[work.childMismatch.children]}-color)`,
    } as CSSProperties,
  };
}

/** Preferred legend display order for statuses. Statuses not listed are appended alphabetically. */
export const STATUS_LEGEND_ORDER = [
  'complete',
  'ontrack',
  'behind',
  'ahead',
  'warning',
  'blocked',
  'new',
  'notstarted',
  'unknown',
] as const;

export interface StatusCount {
  status: string;
  count: number;
}

/**
 * Count issues by their rollup status, returned in {@link STATUS_LEGEND_ORDER} (unlisted
 * statuses appended alphabetically). Only statuses with a non-zero count are included.
 */
export const countIssuesByStatus = (statuses: string[]): StatusCount[] => {
  const counts = new Map<string, number>();
  for (const status of statuses) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  const order = new Map<string, number>(STATUS_LEGEND_ORDER.map((status, index) => [status, index]));
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => {
      const aIndex = order.get(a.status) ?? STATUS_LEGEND_ORDER.length;
      const bIndex = order.get(b.status) ?? STATUS_LEGEND_ORDER.length;
      return aIndex - bIndex || a.status.localeCompare(b.status);
    });
};
