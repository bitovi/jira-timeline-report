import type { CellState, WorkTypeRollup } from '../types';
import { getDrawnStatus, type ColorBy } from '../../shared/timeline/helpers/status';

/**
 * Derive a single matrix cell's state from a child's work-type rollup:
 *
 * - no work of this type (missing rollup or empty `issueKeys`) → `'na'`
 * - work exists but has no due date → `'nodate'`
 * - otherwise → the rollup status (colored swatch).
 */
export const cellState = (rollup: WorkTypeRollup | undefined | null, colorBy: ColorBy = 'dates'): CellState => {
  const hasWork = Boolean(rollup?.issueKeys?.length || (colorBy === 'jira' && rollup?.jiraIssueKeys?.length));
  if (!rollup || !hasWork) return 'na';
  // Jira status mode picks colors without dates, so the ∅ cell is filled with that color.
  if (!rollup.due) return colorBy === 'jira' ? noDateCell(getDrawnStatus(rollup, colorBy)) : 'nodate';
  return getDrawnStatus(rollup, colorBy);
};

/** An undated cell that still has a color (Jira status mode). */
export const noDateCell = (status: string): CellState => `nodate:${status}`;

export const isNoDateCell = (cell: CellState): boolean => cell === 'nodate' || cell.startsWith('nodate:');

/** The color an undated cell carries, or `undefined` for a plain ∅. */
export const noDateColor = (cell: CellState): string | undefined =>
  cell.startsWith('nodate:') ? cell.slice('nodate:'.length) : undefined;
