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
  if (!rollup || !rollup.issueKeys?.length) return 'na';
  if (!rollup.due) return 'nodate';
  return getDrawnStatus(rollup, colorBy);
};
