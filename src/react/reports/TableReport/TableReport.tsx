/**
 * Table report — Phases 1–2 (spec/012-table-and-grouper/plan.md).
 *
 * Phase 1 shipped the "start simple" flat table: add/remove columns, click-to-sort, and per-column
 * type-aware filtering. Phase 2 adds HIERARCHY row-ordering (a `Rows: Sort | Hierarchy` segmented
 * control), absorbing the Estimation Table: in hierarchy mode rows are the full issue tree
 * (depth-first via `reportingHierarchy.childKeys`), the tree column is indented + gets an
 * expand/collapse caret, parent rows show their precomputed rollup values, and the estimation
 * columns render the "last ➡ current" diff with a breakdown modal on Estimated Days.
 *
 * Behind the `tableReport` feature flag at report key `table`. Persistence is Phase 5 — for now view
 * state (columns, sort, filters, row ordering, collapsed keys) lives in local state.
 *
 * Data:
 *  - Flat (sort) mode shows the FULL loaded issue set across ALL hierarchy levels: it prefers the
 *    fully rolled-up set (`allIssuesOrReleases`, so estimation/rollup columns work) and falls back to
 *    `linkIssues(filteredDerivedIssues)` (all levels, no top-level filter) when no rollup obs is wired.
 *  - Hierarchy mode uses the fully rolled-up issue sets (`primaryIssuesOrReleases` = roots,
 *    `allIssuesOrReleases` = the full linked set with `reportingHierarchy.childKeys` + rollups),
 *    exactly like the Estimation Table.
 */
import React, { Suspense, useMemo, useState } from 'react';

import type { CanObservable } from '../../hooks/useCanObservable/useCanObservable';
import { useCanObservable } from '../../hooks/useCanObservable/useCanObservable';
import { useJiraIssueFields } from '../../services/jira/useJiraIssueFields';
import { useAsyncFeatures } from '../../services/features/useFeatures';
import { linkIssues } from '../../../jira/linked-issue';
import { FEATURE_HISTORICALLY_ADJUSTED_ESTIMATES } from '../../../jira/rollup/historical-adjusted-estimated-time/historical-adjusted-estimated-time';
import Stats from '../../Stats/Stats';
import { EstimateBreakdownModal } from './components/EstimateBreakdownModal';
import { PercentCompleteModal } from '../GanttReport/GanttGrid/components/PercentCompleteModal';
import { IssueListModal } from '../shared/IssueListModal';
import { OrderAndColorsModal } from './components/OrderAndColorsModal';
import { makeGetChildren } from '../GanttReport/GanttGrid/helpers/getChildren';
import type { IssueOrRelease } from '../GanttReport/GanttGrid/types';

import { buildColumnCatalog, TREE_CAPABLE_IDS } from './model/buildColumnCatalog';
import {
  applyFilters,
  applySort,
  applyView,
  compareRank,
  cycleSort,
  cycleTreeSort,
  isFilterActive,
  isHierarchySort,
  removeColumn,
  reorderColumn,
} from './model/applyView';
import { buildHierarchyRows } from './model/hierarchyRows';
import {
  cycleGroupSort,
  displayMeasureValue,
  effectiveAggregationId,
  getMeasureRenderer,
  groupIssues,
  isNumericMeasure,
  selectMeasureColumns,
  sortGroups,
} from './model/grouping';
import { aggregations } from './model/aggregations';
import { computePlanningHealth } from './model/planningHealth';
import { issuesByValue, mergeValueOrder, orderValues, supportsOrderAndColors } from './model/valueOrder';
import { segmentColor } from './model/stackedBar';
import { bucketedDateColumn, DATE_GRANULARITIES } from './model/dateBucketing';
import {
  ALL_ISSUES_ROW_COLUMN,
  buildCrossTab,
  cellMembers,
  effectiveMeasures,
  TOTAL_KEY,
  TOTAL_LABEL,
} from './model/crosstab';
import { isNumericColumn } from './model/columns';
import { fieldValueText } from './model/fieldValueText';
import { ColumnHeaderMenu } from './components/ColumnHeaderMenu';

import type { DerivedIssue } from '../../../jira/derived/derive';
import type { EstimationIssue } from './model/estimationTypes';
import type { AggregationId } from './model/aggregations';
import type { DateGranularity } from './model/dateBucketing';
import type { ColumnDefinition, TableIssue } from './model/columns';
import type { FilterState, FilterValue, SortMode, SortState } from './model/applyView';
import type { AggregationOverrides, DateFormatOverrides, GroupSort } from './model/grouping';
import type { DateFormat } from './model/relativeDate';
import type { PlanningHealth, TimingCalculation } from './model/planningHealth';
import type { ValueColors, ValueOrders } from './model/valueOrder';
import type { OrderAndColors } from './components/OrderAndColorsModal';
import type { CrossTab } from './model/crosstab';
import type { HierarchyRow } from './model/hierarchyRows';
import type { IssueFields } from './model/buildColumnCatalog';
import type { TableColumnEntry } from './model/persistence';
import {
  DEFAULT_TABLE_COLUMNS,
  buildColumnEntries,
  entriesToAggregationOverrides,
  entriesToColumnIds,
  entriesToDateFormats,
  entriesToValueColors,
  entriesToValueOrders,
  setEntryFormat,
  setEntryValueSettings,
  toSortState,
} from './model/persistence';

/** A fully rolled-up issue as the pipeline hands it to reports (loose — columns read a narrow slice). */
type RollupIssue = Record<string, unknown> & {
  key?: string;
  hierarchyLevel?: number;
  issue?: { fields?: Record<string, unknown> };
};

export interface TableReportProps {
  filteredDerivedIssuesObs: CanObservable<DerivedIssue[]>;
  rollupTimingLevelsAndCalculationsObs: CanObservable<Array<{ hierarchyLevel: number }>>;
  /**
   * Every hierarchy level's Timing Calculation (not just the hierarchy range's), for the Rolled-up
   * Start/Due Date columns. Absent → each level uses the pipeline default (children, then parent).
   */
  issueTimingCalculationsObs?: CanObservable<TimingCalculation[]>;
  /** Roots for hierarchy mode (top-level rolled-up issues). Spread from TimelineReport baseProps. */
  primaryIssuesOrReleasesObs?: CanObservable<RollupIssue[]>;
  /** The full linked set for hierarchy mode (with `reportingHierarchy.childKeys` + rollups). */
  allIssuesOrReleasesObs?: CanObservable<RollupIssue[]>;
  /**
   * `allIssuesOrReleasesObs` with rows below Report on hidden by the Filters panel (the vm's
   * `visibleIssuesOrReleases`, spec/043). The hierarchy tree takes its children from it. Optional;
   * defaults to `allIssuesOrReleasesObs`.
   */
  visibleIssuesOrReleasesObs?: CanObservable<RollupIssue[]>;

  // --- Phase 5 persisted view state (route-data observables). All optional: when a prop is absent
  // the report falls back to a stable local observable, so it still renders standalone (e.g. in unit
  // tests that don't wire routing). See `useOptionalObs`. ---
  /** Ordered shown-column list — each `{ sourceId, aggregation?, width? }`. */
  tableColumnsObs?: CanObservable<TableColumnEntry[]>;
  /** Active sort column id ('' = no sort). */
  tableSortColumnObs?: CanObservable<string>;
  /** Active sort direction: 'asc' | 'desc'. */
  tableSortDirObs?: CanObservable<string>;
  /** Per-column filter map. */
  tableFiltersObs?: CanObservable<FilterState>;
  /** Row-axis group column id ('' = ungrouped). */
  tableGroupByObs?: CanObservable<string>;
  /** Column-axis (2D) group column id ('' = none). */
  tableGroupByColObs?: CanObservable<string>;
  /**
   * Date-bucket granularity for `tableGroupBy`, when that column is a date/datetime field
   * ('day' | 'week' | 'month' | 'quarter' | 'year', '' = unset → defaults to 'day'). Ignored for
   * non-date group columns (spec/012-table-and-grouper/date-bucket-grouping.md).
   */
  tableGroupByGranularityObs?: CanObservable<string>;
  /** Same as {@link tableGroupByGranularityObs}, for the 2D `tableGroupByCol` dimension. */
  tableGroupByColGranularityObs?: CanObservable<string>;
  /** Cross-tab fields axis: 'rows' | 'cols'. */
  tableFieldAxisObs?: CanObservable<string>;
  /** Show the cross-tab's right-edge "Total" column (per-row sum). Default off. */
  tableShowRowTotalsObs?: CanObservable<boolean>;
  /** Show the cross-tab's bottom "Total" row (per-column sum). Default off. */
  tableShowColTotalsObs?: CanObservable<boolean>;
}

/**
 * A stable no-op observable used when an optional hierarchy-mode observable prop is absent (e.g. in
 * Phase 1 unit tests). Module-level so its identity never changes across renders — {@link useCanObservable}
 * subscribes on identity, and hooks must be called unconditionally.
 */
const EMPTY_OBS: CanObservable<RollupIssue[]> = {
  value: [],
  get: () => [],
  getData: () => [],
  on: () => {},
  off: () => {},
  set: () => {},
} as unknown as CanObservable<RollupIssue[]>;

/** No Timing Calculation settings: every level uses the pipeline default. */
const NO_TIMING: TimingCalculation[] = [];
const EMPTY_TIMING_OBS = EMPTY_OBS as unknown as CanObservable<TimingCalculation[]>;

/**
 * A minimal writable CanObservable backed by a plain closure — the local fallback used when a
 * persisted-state prop is absent. `.value` reads/writes live and fires subscribers, so
 * {@link useCanObservable} re-renders on write exactly like a real route-data observable.
 */
function createLocalObs<T>(initial: T): CanObservable<T> {
  let current = initial;
  const handlers = new Set<() => void>();
  const notify = () => handlers.forEach((h) => h());
  const o = {
    get value() {
      return current;
    },
    set value(v: T) {
      current = v;
      notify();
    },
    get: () => current,
    getData: () => current,
    set: (v: T) => {
      current = v;
      notify();
    },
    on: (h: () => void) => {
      handlers.add(h);
    },
    off: (h: () => void) => {
      handlers.delete(h);
    },
  };
  return o as unknown as CanObservable<T>;
}

/** Resolve to the provided observable, or a stable local fallback seeded with `initial`. */
function useOptionalObs<T>(obs: CanObservable<T> | undefined, initial: T): CanObservable<T> {
  const ref = React.useRef<CanObservable<T> | null>(null);
  if (ref.current === null) ref.current = createLocalObs(initial);
  return obs ?? ref.current;
}

/**
 * Adapt a linked DerivedIssue into the loose {@link TableIssue} shape the column model reads.
 * Spreads the whole derived issue so the normalized top-level properties (`parentKey`, `team`,
 * `projectKey`, `status`, `storyPoints`, `dueDate`, …) are available to normalized field sources
 * (issues-plan.md #3/#4), and surfaces the raw Jira `issue.fields` map under `fields` for the raw
 * fallback — matching how {@link toHierarchyIssue} already exposes both.
 */
function toTableIssue(issue: DerivedIssue, planningHealth?: PlanningHealthLookup): TableIssue {
  return withPlanningHealth(
    { ...issue, fields: issue.issue?.fields as Record<string, unknown> | undefined },
    planningHealth,
  );
}

/**
 * Adapt a rolled-up issue for hierarchy mode: keep every field the column model / breakdown modal
 * reads (key, summary, url, derivedTiming, completionRollup, reportingHierarchy, issueLastPeriod,
 * team, storyPointsMedian, raw `issue`) and surface Jira fields under `fields` (keyed by display
 * name) the same way flat mode does, so identity/field columns behave identically in both modes.
 */
function toHierarchyIssue(issue: RollupIssue, planningHealth?: PlanningHealthLookup): TableIssue {
  return withPlanningHealth({ ...issue, fields: issue.issue?.fields }, planningHealth);
}

/** Planning-health values by issue key, or `null` while the `planningHealth` flag is off. */
type PlanningHealthLookup = Map<string, PlanningHealth> | null;

/** Attach the row's {@link PlanningHealth} (read by the `planning:*` columns) when there is one. */
function withPlanningHealth(issue: TableIssue, planningHealth?: PlanningHealthLookup): TableIssue {
  const health = planningHealth && issue.key ? planningHealth.get(issue.key) : undefined;
  return health ? { ...issue, planningHealth: health } : issue;
}

/** Distinct rendered-string values a column takes across the issue set (for `select` filters). */
function distinctValues(column: ColumnDefinition, issues: TableIssue[]): string[] {
  const seen = new Set<string>();
  for (const issue of issues) {
    // `fieldValueText` matches what the cell shows and what the `select` filter predicate compares
    // against, so an object-valued column offers real choices ("High", "Arthur Pankiewicz") rather
    // than a single "[object Object]" entry that every row would match.
    const text = fieldValueText(column.getValue(issue));
    if (text !== '') seen.add(text);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/** Placeholder shown for an empty cross-tab cell (no members). */
const EMPTY_CELL = '·';

/**
 * A comma-joined list cell (e.g. a `distinct` aggregation over a text column, or the group-header
 * identity-list fallback) can grow arbitrarily long — with no fixed table layout, a single very long
 * joined string just stretches the WHOLE table wider instead of wrapping. Once the joined text
 * exceeds this many characters, cap the cell at a fixed width and let it wrap onto multiple lines.
 * Inline styles (not Tailwind classes) on purpose — see STICKY_BG comment above: the app loads a
 * precompiled `dist/production.css`, so a brand-new utility class here wouldn't apply without a
 * `build:css` rebuild.
 */
const LONG_LIST_WRAP_THRESHOLD = 80;
const LONG_LIST_MAX_WIDTH = 480;

/** Style override for a list cell whose joined text is long enough to need wrapping (see above). */
function longListWrapStyle(text: string): React.CSSProperties | undefined {
  if (text.length <= LONG_LIST_WRAP_THRESHOLD) return undefined;
  return { maxWidth: LONG_LIST_MAX_WIDTH, whiteSpace: 'normal', wordBreak: 'break-word' };
}

// --- Phase 6: sticky headers / frozen label columns (design §8) ------------------------------------
// Implemented with inline React.CSSProperties objects rather than Tailwind utilities on purpose: the
// app loads PRECOMPILED Tailwind from dist/production.css (see MEMORY note), so a newly-introduced
// `sticky`/`top-0`/`left-*` utility that isn't already in that build would silently not apply at
// runtime. Inline styles are guaranteed to render and let us express exact left offsets. Every sticky
// cell needs an OPAQUE background so scrolled-under content doesn't bleed through — we use white
// (the @atlaskit `elevation.surface` table background) uniformly for guaranteed opacity.
const STICKY_BG = '#ffffff';
// z-index layering: frozen label column sits above the body, the sticky header row above that, and
// the header ∩ frozen-column corner above everything so it stays crisp in both scroll directions.
const Z_HEADER = 20;
const Z_FROZEN = 30;
const Z_CORNER = 40;
// Explicit widths for the frozen label columns so a second frozen column can be offset deterministically
// (its `left` = the first column's width). Only needed where two columns freeze (2D "Down rows").
const FROZEN_COL1_W = 180;
const FROZEN_COL2_W = 120;
// Height of a single header row, used as the `top` offset for the SECOND header row in the 2D
// "Across cols" two-row header so both rows stack and stay visible on vertical scroll. Matches the
// p-2 (8px top+bottom) padding plus a ~1rem line box.
const HEADER_ROW_H = 37;
// Cross-tab ("then") only: a faint vertical rule on the right edge of the LAST frozen column, marking
// where the frozen labels end and the horizontally-scrolling cells begin. A box-shadow rather than border-right: with
// border-collapse:collapse the table owns the borders, so a border on a sticky cell stays behind when
// the cell sticks — the inset shadow is painted by the cell itself and moves with it.
const FROZEN_EDGE: React.CSSProperties = { boxShadow: 'inset -1px 0 0 #dfe1e6' };

/** Header cell that sticks to the top on vertical scroll. */
const stickyHeaderStyle = (extra?: React.CSSProperties): React.CSSProperties => ({
  position: 'sticky',
  top: 0,
  zIndex: Z_HEADER,
  background: STICKY_BG,
  ...extra,
});
/** Body label cell that freezes to the left on horizontal scroll. */
const frozenLabelStyle = (left = 0, extra?: React.CSSProperties): React.CSSProperties => ({
  position: 'sticky',
  left,
  zIndex: Z_FROZEN,
  background: STICKY_BG,
  ...extra,
});
/** The header ∩ frozen-column corner: sticks in BOTH directions, above both other layers. */
const stickyCornerStyle = (left = 0, top = 0, extra?: React.CSSProperties): React.CSSProperties => ({
  position: 'sticky',
  top,
  left,
  zIndex: Z_CORNER,
  background: STICKY_BG,
  ...extra,
});

/**
 * Table chrome to match the mock (spec/012 mockups/table-report.html, issues-plan.md #5). Injected as
 * a literal `<style>` block scoped to `[data-testid="table-report"]` rather than Tailwind utilities on
 * purpose: the app/Storybook load PRECOMPILED Tailwind (see MEMORY note + the sticky-style comment
 * above), so newly-introduced utilities like `border`/`rounded` would silently not apply. Literal CSS
 * always applies. Colours are the mock's Atlaskit-ish neutrals.
 */
/**
 * Small increasing-indent glyph shown next to a tree-capable column's label when it holds the
 * Hierarchy (tree) sort — a visible hint that the table is nested by this column
 * (design/tree-column-brainstorm §3).
 */
const HierarchySortGlyph: React.FC = () => (
  <svg
    viewBox="0 0 16 16"
    width="12"
    height="12"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.6}
    strokeLinecap="round"
    className="inline-block ml-1 align-middle text-blue-400"
    aria-hidden="true"
  >
    <line x1="2" y1="4" x2="13" y2="4" />
    <line x1="6" y1="8" x2="13" y2="8" />
    <line x1="10" y1="12" x2="13" y2="12" />
  </svg>
);

const TABLE_STYLES = `
/* The table wrapper is its OWN scroll container, in both axes. The shell gives the Table report the
   viewport's leftover height (REPORT_TYPES_FILLING_HEIGHT in TimelineReport) and the report root is a
   flex column, so this wrapper shrinks to fit that height (flex: 0 1 auto + min-height: 0) and
   scrolls itself instead of the page. A table that fits stays its natural size.

   Scrolling the page instead (the previous design) moved the report controls and the Save /
   Fullscreen buttons sideways with a wide table, and the sticky-left frozen columns pinned to the
   padded page edge, so scrolled cells showed through in the gutter to their left. Inside this
   wrapper, the sticky top:0 header and sticky left:0 frozen columns pin to its edges exactly.

   Embedded in a Report of Reports there's no bounded height, so the wrapper grows to the table's
   height and only scrolls horizontally. */
[data-testid="table-report"] .overflow-x-auto {
  border: 1px solid #dfe1e6;
  border-radius: 8px;
  background: #fff;
  overflow: auto;
  flex: 0 1 auto;
  min-height: 0;
  max-width: 100%;
}
@media print {
  /* On paper the table is as big as it needs to be; PrintReportButton scales it to the page. */
  [data-testid="table-report"] .overflow-x-auto { overflow: visible; width: max-content; min-width: 100%; }
}
[data-testid="table-report"] table { border-collapse: collapse; width: 100%; font-size: 13px; }
[data-testid="table-report"] thead th {
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: #626f86;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  border-bottom: 2px solid #dfe1e6;
  white-space: nowrap;
  padding: 8px 12px;
}
/* The label sits inside a <button>; Tailwind/normalize preflight resets button text-transform/color,
   so re-apply the uppercase-subtle header treatment directly to it. */
[data-testid="table-report"] thead th [data-testid="table-header-sort"] {
  text-transform: uppercase;
  color: #626f86;
  font-weight: 600;
  font-size: 12px;
  letter-spacing: 0.03em;
}
[data-testid="table-report"] tbody td { border-bottom: 1px solid #f1f2f4; vertical-align: middle; }
[data-testid="table-report"] tbody tr:hover td { background: #f7f8f9; }
[data-testid="table-report"] tbody tr[data-testid="table-group-header"]:hover td { background: #f4f5f7; }
[data-testid="table-report"] tbody a { color: #0c66e4; text-decoration: none; }
[data-testid="table-report"] tbody a:hover { text-decoration: underline; }
/* Combined "Icon & Summary" / Summary column: the summary link looks like plain body text at rest
   and only reveals the link affordance on hover/focus (design/tree-column-brainstorm §5). The class
   selector overrides the generic tbody-a blue above. */
[data-testid="table-report"] tbody a.table-summary-link { color: inherit; text-decoration: none; }
[data-testid="table-report"] tbody a.table-summary-link:hover,
[data-testid="table-report"] tbody a.table-summary-link:focus-visible { color: #0c66e4; text-decoration: underline; }
/* Column drag-and-drop reordering (spec/012 column-reordering). New Tailwind utilities won't apply
   (precompiled CSS), so the reveal/affordance lives here. The grip is hidden at rest so the resting
   header renders identically to before — revealed only on header hover, grip focus, or active drag. */
[data-testid="table-report"] thead th [data-testid="table-header-drag-handle"] { opacity: 0; transition: opacity 120ms ease; }
[data-testid="table-report"] thead th:hover [data-testid="table-header-drag-handle"],
[data-testid="table-report"] thead th [data-testid="table-header-drag-handle"]:focus-visible { opacity: 1; }
[data-testid="table-report"] thead th[data-dragging="true"] [data-testid="table-header-drag-handle"] { opacity: 1; }
[data-testid="table-report"] thead th[data-dragging="true"] { opacity: 0.5; }
[data-testid="table-report"] thead th[data-drag-over="true"] { box-shadow: inset 2px 0 0 #0c66e4; }
/* Aggregation tag shown next to a cross-tab measure's field name (e.g. "Sum", "Distinct list") so
   it's clear how each cell value was rolled up. Literal CSS (precompiled Tailwind) — mirrors the
   spec mockup's agg-tag pill. */
[data-testid="table-report"] .agg-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #f1f2f4;
  color: #626f86;
  font-size: 11px;
  font-weight: 600;
  text-transform: none;
  letter-spacing: 0;
  vertical-align: middle;
}
`;

interface CrossTabTableProps {
  crossTab: CrossTab;
  /** The field grouped down the rows. */
  rowColumn: ColumnDefinition;
  /** The field grouped across the columns. */
  colColumn: ColumnDefinition;
  /** The measure columns aggregated in each cell (shown columns minus identity minus both groups). */
  measures: ColumnDefinition[];
  fieldAxis: 'rows' | 'cols' | 'hidden';
  /** Show the synthetic "Total" column (right edge) — the sum across each row. Default off. */
  showRowTotals: boolean;
  /** Show the synthetic "Total" row (bottom) — the sum down each column. Default off. */
  showColTotals: boolean;
  overrides: AggregationOverrides;
  /** Set/clear a measure's per-column aggregation override (the same handler the flat/1D header uses). */
  onAggregationChange: (columnId: string, value: AggregationId) => void;
  /** Per-column date formats (date measures' Min/Max/Range follow them). */
  dateFormats: DateFormatOverrides;
  /** Set a date measure's format (the same handler the flat/1D header uses). */
  onFormatChange: (columnId: string, value: DateFormat) => void;
  /** Remove a measure column from the shown columns (the same handler the flat/1D header uses). */
  onRemoveColumn: (columnId: string) => void;
  /** Open the issue-list modal from a cell (e.g. an Estimate Progress bar segment). */
  onShowIssues: (title: string, issues: TableIssue[]) => void;
  /** Per-column value orders (Count by value / Stacked bar / Distinct list). */
  valueOrders: ValueOrders;
  /** Per-column picked colours (Stacked bar). */
  valueColors: ValueColors;
  /** Open a measure's Order and colors editor (the same handler the flat/1D header uses). */
  onEditOrderAndColors: (columnId: string) => void;
}

/**
 * The 2D cross-tab render (Phase 4, design §7). One field runs down the rows, the other across the
 * columns; each cell shows one aggregated measure value over the `row ∩ column` issues, plus a total
 * column and total row.
 *
 *  - **Down rows** (`fieldAxis === 'rows'`, default): a single header row of column-values; each
 *    row-value spans one *sub-row per measure* (a "Field" column names the measure). Stays narrow.
 *  - **Across cols** (`fieldAxis === 'cols'`): a merged two-row header — each column-value spans a
 *    block of measure sub-columns — one row per row-value. Today's Grouper pivot shape.
 *  - **Hidden** (`fieldAxis === 'hidden'`, only offered when there's a single measure): same shape
 *    as Down rows but drops the redundant per-row "Field" column entirely — the sole measure's
 *    name/aggregation tag/`⋯` menu aren't shown anywhere (not merely relocated); the corner header
 *    is just the row-field's own label. Falls back to Down rows if there's more than one measure
 *    (e.g. a column was added while hidden was active).
 */
const CrossTabTable: React.FC<CrossTabTableProps> = ({
  crossTab,
  rowColumn,
  colColumn,
  measures,
  fieldAxis,
  showRowTotals,
  showColTotals,
  overrides,
  onAggregationChange,
  dateFormats,
  onFormatChange,
  onRemoveColumn,
  onShowIssues,
  valueOrders,
  valueColors,
  onEditOrderAndColors,
}) => {
  const { rowAxis, colAxis, rowTotals, colTotals, grandTotal } = crossTab;
  // Column keys/titles with the synthetic total appended — only when its toggle is on. The right-
  // edge "Total" column (a per-row sum across columns) is gated on `showRowTotals`; the bottom
  // "Total" row (a per-column sum down rows) is gated on `showColTotals`. Every render branch below
  // (hidden/rows/cols) consumes these same arrays, so this is the only place that needs to change.
  const colKeys = showRowTotals ? [...colAxis.keys, TOTAL_KEY] : colAxis.keys;
  const colTitles = showRowTotals ? [...colAxis.titles, TOTAL_LABEL] : colAxis.titles;
  const rowKeys = showColTotals ? [...rowAxis.keys, TOTAL_KEY] : rowAxis.keys;
  const rowTitles = showColTotals ? [...rowAxis.titles, TOTAL_LABEL] : rowAxis.titles;

  const countFor = (rowKey: string) => (rowKey === TOTAL_KEY ? grandTotal.length : (rowTotals[rowKey]?.length ?? 0));

  // The aggregation label shown as a tag next to each measure's field name (e.g. "Sum",
  // "Distinct list") — mirrors the mockup's per-field `agg-tag` so it's clear how each cell value
  // was computed.
  const aggLabel = (measure: ColumnDefinition) =>
    aggregations[effectiveAggregationId(measure, overrides[measure.id])].label;
  // The measure's field name + aggregation tag, plus a hover-reveal `⋯` menu offering Aggregation and
  // Remove column (no sort/filter/move here — those aren't meaningful for a cross-tab measure).
  const fieldName = (measure: ColumnDefinition) => (
    <div className="group flex items-center min-w-0">
      <span className="truncate" title={measure.label}>
        {measure.label}
      </span>
      <span className="agg-tag flex-none">{aggLabel(measure)}</span>
      <ColumnHeaderMenu
        column={measure}
        onRemove={() => onRemoveColumn(measure.id)}
        aggregationOverride={overrides[measure.id]}
        onAggregationChange={(value) => onAggregationChange(measure.id, value)}
        aggregationActive
        format={dateFormats[measure.id]}
        onFormatChange={(value) => onFormatChange(measure.id, value)}
        onEditOrderAndColors={supportsOrderAndColors(measure) ? () => onEditOrderAndColors(measure.id) : undefined}
      />
    </div>
  );

  const cell = (rowKey: string, colKey: string, measure: ColumnDefinition) => {
    const aggId = effectiveAggregationId(measure, overrides[measure.id]);
    const customRender = getMeasureRenderer(measure, aggId);
    const members = cellMembers(crossTab, rowKey, colKey);
    if (members.length === 0) return EMPTY_CELL;
    const valueOrder = valueOrders[measure.id];
    if (customRender) return customRender({ members, onShowIssues, valueOrder, valueColors: valueColors[measure.id] });
    const text = displayMeasureValue(measure, members, {
      aggregation: overrides[measure.id],
      dateFormat: dateFormats[measure.id],
      valueOrder,
    });
    return text === '' ? EMPTY_CELL : text;
  };

  // Right-align only when the measure's effective aggregation always produces a number (sum/avg/
  // min/max/count, but not min/max over a date) — a `range` (date span) or `distinct` (list) result
  // stays left-aligned. A null
  // measure (no measures at all — shouldn't normally happen, `effectiveMeasures` always supplies at
  // least the synthetic issue-count measure) renders `EMPTY_CELL` and stays left-aligned.
  const isNumericCell = (measure: ColumnDefinition | null) =>
    measure != null && isNumericMeasure(measure, effectiveAggregationId(measure, overrides[measure.id]));
  const cellClass = (colKey: string, measure: ColumnDefinition | null) =>
    `p-2 align-top border-b border-neutral-201 ${isNumericCell(measure) ? 'text-right' : 'text-left'} ${colKey === TOTAL_KEY ? 'font-semibold bg-neutral-101' : ''}`;

  // "Hidden" only makes sense with a single measure (there's nowhere left to distinguish a second
  // measure's rows once the "Field" column is gone) — fall back to Down rows otherwise.
  const effectiveFieldAxis = fieldAxis === 'hidden' && measures.length > 1 ? 'rows' : fieldAxis;

  if (effectiveFieldAxis === 'hidden') {
    // Hidden: identical shape to Down rows, minus the per-row "Field" column entirely — the sole
    // measure's name/agg-tag/menu are dropped from view (not merely relocated), so the corner header
    // is just the row-field's own label. There's no UI to change the measure's aggregation while
    // hidden is active; switch to Down rows/Across cols to do that, then switch back.
    const soleMeasure = measures[0] ?? null;
    return (
      <div className="overflow-x-auto">
        <table className="w-full" data-testid="table-crosstab" data-field-axis="hidden">
          <thead>
            <tr className="border-b border-neutral-301">
              <th
                className="p-2 text-left font-semibold"
                data-testid="table-crosstab-row-label"
                style={stickyCornerStyle(0, 0, { width: FROZEN_COL1_W, minWidth: FROZEN_COL1_W, ...FROZEN_EDGE })}
              >
                {rowColumn.label}
              </th>
              {colTitles.map((title, i) => (
                <th
                  key={colKeys[i]}
                  className={`p-2 font-semibold ${soleMeasure && isNumericCell(soleMeasure) ? 'text-right' : 'text-left'} ${colKeys[i] === TOTAL_KEY ? 'bg-neutral-101' : ''}`}
                  style={stickyHeaderStyle()}
                >
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowKeys.map((rowKey, rowIdx) => (
              <tr
                key={rowKey}
                data-testid={rowKey === TOTAL_KEY ? 'table-crosstab-total-row' : 'table-crosstab-row'}
                className={rowKey === TOTAL_KEY ? 'bg-neutral-101 font-semibold' : ''}
              >
                <td
                  className="p-2 align-top font-semibold border-t border-neutral-301"
                  style={frozenLabelStyle(0, { width: FROZEN_COL1_W, minWidth: FROZEN_COL1_W, ...FROZEN_EDGE })}
                >
                  {rowTitles[rowIdx]}
                  <span className="text-neutral-801 font-normal"> {countFor(rowKey)}</span>
                </td>
                {colKeys.map((colKey) => (
                  <td key={colKey} className={cellClass(colKey, soleMeasure)} data-testid="table-crosstab-cell">
                    {soleMeasure ? cell(rowKey, colKey, soleMeasure) : EMPTY_CELL}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (effectiveFieldAxis === 'rows') {
    // ↓ Down rows: one header row (row-field, Field, each col-value…, Total); one sub-row per measure.
    return (
      <div className="overflow-x-auto">
        <table className="w-full" data-testid="table-crosstab" data-field-axis="rows">
          <thead>
            <tr className="border-b border-neutral-301">
              <th
                className="p-2 text-left font-semibold"
                data-testid="table-crosstab-row-label"
                style={stickyCornerStyle(0, 0, { width: FROZEN_COL1_W, minWidth: FROZEN_COL1_W })}
              >
                {rowColumn.label}
              </th>
              <th
                className="p-2 text-left font-semibold text-neutral-801"
                style={stickyCornerStyle(FROZEN_COL1_W, 0, {
                  width: FROZEN_COL2_W,
                  minWidth: FROZEN_COL2_W,
                  ...FROZEN_EDGE,
                })}
              >
                Field
              </th>
              {colTitles.map((title, i) => (
                <th
                  key={colKeys[i]}
                  className={`p-2 text-right font-semibold ${colKeys[i] === TOTAL_KEY ? 'bg-neutral-101' : ''}`}
                  style={stickyHeaderStyle()}
                >
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowKeys.map((rowKey, rowIdx) => (
              <React.Fragment key={rowKey}>
                {measures.map((measure, mIdx) => (
                  <tr
                    key={`${rowKey}-${measure.id}`}
                    data-testid={rowKey === TOTAL_KEY ? 'table-crosstab-total-row' : 'table-crosstab-row'}
                    className={rowKey === TOTAL_KEY ? 'bg-neutral-101 font-semibold' : ''}
                  >
                    {mIdx === 0 && (
                      <td
                        rowSpan={measures.length || 1}
                        className="p-2 align-top font-semibold border-t border-neutral-301"
                        style={frozenLabelStyle(0, { width: FROZEN_COL1_W, minWidth: FROZEN_COL1_W })}
                      >
                        {rowTitles[rowIdx]}
                        <span className="text-neutral-801 font-normal"> {countFor(rowKey)}</span>
                      </td>
                    )}
                    <td
                      className="p-2 align-top text-neutral-801"
                      style={frozenLabelStyle(FROZEN_COL1_W, {
                        width: FROZEN_COL2_W,
                        minWidth: FROZEN_COL2_W,
                        ...FROZEN_EDGE,
                      })}
                    >
                      {fieldName(measure)}
                    </td>
                    {colKeys.map((colKey) => (
                      <td key={colKey} className={cellClass(colKey, measure)} data-testid="table-crosstab-cell">
                        {cell(rowKey, colKey, measure)}
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // → Across cols: merged two-row header (column-value spanning a block of measure sub-columns).
  const span = measures.length || 1;
  return (
    <div className="overflow-x-auto">
      <table className="w-full" data-testid="table-crosstab" data-field-axis="cols">
        <thead>
          <tr className="border-b border-neutral-201">
            {/* Frozen corner: spans both header rows AND sticks left, so it stays put in both directions. */}
            <th
              rowSpan={2}
              className="p-2 text-left font-semibold align-bottom"
              data-testid="table-crosstab-row-label"
              style={stickyCornerStyle(0, 0, { width: FROZEN_COL1_W, minWidth: FROZEN_COL1_W, ...FROZEN_EDGE })}
            >
              {rowColumn.label}
            </th>
            {/* Row 1 (column-value blocks): sticks at the very top. */}
            {colTitles.map((title, i) => (
              <th
                key={colKeys[i]}
                colSpan={span}
                className={`p-2 text-center font-semibold border-l border-neutral-301 ${colKeys[i] === TOTAL_KEY ? 'bg-neutral-101' : ''}`}
                style={stickyHeaderStyle()}
              >
                {title}
              </th>
            ))}
          </tr>
          {/* Row 2 (measure sub-headers): sticks BELOW row 1 (top = header row height) so both stay visible. */}
          <tr className="border-b border-neutral-301">
            {colKeys.map((colKey) =>
              measures.map((measure, mIdx) => (
                <th
                  key={`${colKey}-${measure.id}`}
                  className={`p-2 font-medium text-neutral-801 ${isNumericCell(measure) ? 'text-right' : 'text-left'} ${mIdx === 0 ? 'border-l border-neutral-301' : ''} ${colKey === TOTAL_KEY ? 'bg-neutral-101' : ''}`}
                  style={stickyHeaderStyle({ top: HEADER_ROW_H })}
                >
                  {fieldName(measure)}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {rowKeys.map((rowKey, rowIdx) => (
            <tr
              key={rowKey}
              data-testid={rowKey === TOTAL_KEY ? 'table-crosstab-total-row' : 'table-crosstab-row'}
              className={
                rowKey === TOTAL_KEY
                  ? 'bg-neutral-101 font-semibold border-t border-neutral-301'
                  : 'border-b border-neutral-201'
              }
            >
              <td
                className="p-2 align-top font-semibold"
                style={frozenLabelStyle(0, { width: FROZEN_COL1_W, minWidth: FROZEN_COL1_W, ...FROZEN_EDGE })}
              >
                {rowTitles[rowIdx]}
                <span className="text-neutral-801 font-normal"> {countFor(rowKey)}</span>
              </td>
              {colKeys.map((colKey) =>
                measures.map((measure, mIdx) => (
                  <td
                    key={`${colKey}-${measure.id}`}
                    className={`p-2 align-top ${isNumericCell(measure) ? 'text-right' : 'text-left'} ${mIdx === 0 ? 'border-l border-neutral-301' : ''} ${colKey === TOTAL_KEY ? 'bg-neutral-101' : ''}`}
                    data-testid="table-crosstab-cell"
                  >
                    {cell(rowKey, colKey, measure)}
                  </td>
                )),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const TableReportInner: React.FC<TableReportProps> = ({
  filteredDerivedIssuesObs,
  issueTimingCalculationsObs,
  primaryIssuesOrReleasesObs,
  allIssuesOrReleasesObs,
  visibleIssuesOrReleasesObs,
  tableColumnsObs,
  tableSortColumnObs,
  tableSortDirObs,
  tableFiltersObs,
  tableGroupByObs,
  tableGroupByColObs,
  tableGroupByGranularityObs,
  tableGroupByColGranularityObs,
  tableFieldAxisObs,
  tableShowRowTotalsObs,
  tableShowColTotalsObs,
}) => {
  const filteredDerivedIssues = useCanObservable(filteredDerivedIssuesObs) || [];
  const issueTimingCalculations = useCanObservable(issueTimingCalculationsObs ?? EMPTY_TIMING_OBS) || NO_TIMING;
  const primaryIssues = useCanObservable(primaryIssuesOrReleasesObs ?? EMPTY_OBS) || [];
  const allRollupIssues = useCanObservable(allIssuesOrReleasesObs ?? EMPTY_OBS) || [];
  const visibleRollupIssues = useCanObservable(visibleIssuesOrReleasesObs ?? allIssuesOrReleasesObs ?? EMPTY_OBS) || [];
  const fields = useJiraIssueFields() as IssueFields;
  // Not the suspending `useFeatures`: the report already suspends on its field catalog, and a second
  // suspension re-opens the issues-vs-catalog race `ChildReport.tableChild.test.tsx` guards. Until
  // the flags load, `planningHealth` reads as off and the planning columns appear a moment later.
  const planningHealth = useAsyncFeatures().features?.planningHealth ?? false;

  const catalog = useMemo(() => buildColumnCatalog(fields, { planningHealth }), [fields, planningHealth]);
  const catalogById = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);

  // Flat-mode issue set: the FULL loaded issue set across all hierarchy levels (design fix — flat/sort
  // mode used to be filtered to the top level, hiding most rows). Prefer the rolled-up set so estimation
  // columns have rollup fields; fall back to the linked derived issues (e.g. unit tests with no rollup
  // obs), with no top-level filter.
  //
  // Rows carry their planning-health values (spec/044) when the flag is on. They come from every
  // loaded issue linked by `parentKey`, not from the rollup, which only spans the hierarchy range; the
  // rolled-up dates apply each level's Timing Calculation along the way.
  const planningHealthByKey = useMemo<PlanningHealthLookup>(
    () => (planningHealth ? computePlanningHealth(filteredDerivedIssues, issueTimingCalculations) : null),
    [planningHealth, filteredDerivedIssues, issueTimingCalculations],
  );
  const flatIssues = useMemo<TableIssue[]>(() => {
    if (allRollupIssues.length > 0) return allRollupIssues.map((issue) => toHierarchyIssue(issue, planningHealthByKey));
    return linkIssues(filteredDerivedIssues).map((issue) =>
      toTableIssue(issue as unknown as DerivedIssue, planningHealthByKey),
    );
  }, [allRollupIssues, filteredDerivedIssues, planningHealthByKey]);

  // Hierarchy-mode issue sets (Phase 2): the fully rolled-up roots + full linked set.
  const hierarchyRoots = useMemo<TableIssue[]>(
    () => primaryIssues.map((issue) => toHierarchyIssue(issue, planningHealthByKey)),
    [primaryIssues, planningHealthByKey],
  );
  const hierarchyAll = useMemo<TableIssue[]>(
    () => allRollupIssues.map((issue) => toHierarchyIssue(issue, planningHealthByKey)),
    [allRollupIssues, planningHealthByKey],
  );
  // The tree's children: the full set minus rows the Filters panel hides below Report on. Filter
  // options and the Percent Complete modal keep using the full set, as the Gantt's modal does.
  const hierarchyVisible = useMemo<TableIssue[]>(
    () =>
      visibleRollupIssues === allRollupIssues
        ? hierarchyAll
        : visibleRollupIssues.map((issue) => toHierarchyIssue(issue, planningHealthByKey)),
    [visibleRollupIssues, allRollupIssues, hierarchyAll, planningHealthByKey],
  );

  // --- Phase 5 persisted configuration (route-data observables, with local fallback) ---------------
  // Configuration that should survive reload / be URL-shareable lives in observables. The per-column
  // aggregation override folds into each column entry (schema `{ sourceId, aggregation?, width? }`),
  // so there is no separate persisted aggregation map.
  const columnsObs = useOptionalObs(tableColumnsObs, DEFAULT_TABLE_COLUMNS);
  const sortColumnObs = useOptionalObs(tableSortColumnObs, 'identity:treeSummary');
  const sortDirObs = useOptionalObs(tableSortDirObs, 'tree');
  const filtersObs = useOptionalObs(tableFiltersObs, {} as FilterState);
  const groupByObs = useOptionalObs(tableGroupByObs, '');
  const groupByColObs = useOptionalObs(tableGroupByColObs, '');
  const groupByGranularityObs = useOptionalObs(tableGroupByGranularityObs, '');
  const groupByColGranularityObs = useOptionalObs(tableGroupByColGranularityObs, '');
  const fieldAxisObs = useOptionalObs(tableFieldAxisObs, 'rows');
  const showRowTotalsObs = useOptionalObs(tableShowRowTotalsObs, false);
  const showColTotalsObs = useOptionalObs(tableShowColTotalsObs, false);

  const columnEntries = useCanObservable(columnsObs) || DEFAULT_TABLE_COLUMNS;
  const sortColumnId = useCanObservable(sortColumnObs) || '';
  const sortDir = useCanObservable(sortDirObs) || 'asc';
  const filters = useCanObservable(filtersObs) || {};
  const groupByRaw = useCanObservable(groupByObs) || '';
  const groupByColRaw = useCanObservable(groupByColObs) || '';
  const groupByGranularityRaw = useCanObservable(groupByGranularityObs) || '';
  const groupByColGranularityRaw = useCanObservable(groupByColGranularityObs) || '';
  const fieldAxis = (useCanObservable(fieldAxisObs) || 'rows') as 'rows' | 'cols' | 'hidden';
  const showRowTotals = !!useCanObservable(showRowTotalsObs);
  const showColTotals = !!useCanObservable(showColTotalsObs);

  const columnIds = useMemo(() => entriesToColumnIds(columnEntries), [columnEntries]);
  const aggregationOverrides = useMemo<Record<string, AggregationId>>(
    () => entriesToAggregationOverrides(columnEntries),
    [columnEntries],
  );
  const dateFormats = useMemo(() => entriesToDateFormats(columnEntries), [columnEntries]);
  const valueOrders = useMemo(() => entriesToValueOrders(columnEntries), [columnEntries]);
  const valueColors = useMemo(() => entriesToValueColors(columnEntries), [columnEntries]);
  const sort = useMemo<SortState>(() => toSortState(sortColumnId, sortDir), [sortColumnId, sortDir]);
  // `groupBy`/`groupByCol` are null when unset (the rest of the component reasons in terms of null).
  const groupBy = groupByRaw || null;
  const groupByCol = groupByColRaw || null;

  // Row ordering is a property of the tree column's sort (design/tree-column-brainstorm §3/§4): the
  // table nests when a tree-capable column holds the `tree` sort AND we aren't grouping (grouping and
  // hierarchy are mutually exclusive). `activeTreeId` is the column that owns the indent + caret.
  const isHierarchy = isHierarchySort(sort, TREE_CAPABLE_IDS) && groupBy == null && groupByCol == null;
  const activeTreeId = isHierarchy ? sort!.columnId : null;

  // Ephemeral UI toggles — deliberately NOT persisted (pure expand/collapse view state + modal).
  const [collapsedKeys, setCollapsedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [breakdownIssue, setBreakdownIssue] = useState<TableIssue | null>(null);
  const [percentBreakdownIssue, setPercentBreakdownIssue] = useState<TableIssue | null>(null);
  // The issue list a grouped/cross-tab cell opened (Estimate Progress bar segments, spec/044).
  const [issueList, setIssueList] = useState<{ title: string; issues: TableIssue[] } | null>(null);
  const showIssues = (title: string, issues: TableIssue[]) => setIssueList({ title, issues });
  // The column whose Order and colors editor is open.
  const [orderAndColorsColumnId, setOrderAndColorsColumnId] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set());
  // Group-ordering control: local-only (not in the Phase 5 persisted schema, plan lines 199-210).
  const [groupSort, setGroupSort] = useState<GroupSort>({ by: 'label', dir: 'asc' });

  // --- Write-back helpers: write persisted state back via obs.value = next (not setState) -----------
  const writeColumns = (nextIds: string[], nextOverrides: Record<string, AggregationId> = aggregationOverrides) => {
    columnsObs.value = buildColumnEntries(nextIds, nextOverrides, columnEntries);
  };
  const setSort = (next: SortState) => {
    sortColumnObs.value = next ? next.columnId : '';
    if (next) sortDirObs.value = next.dir;
  };

  // Resolve shown column ids into definitions (dropping any that no longer exist in the catalog).
  const columns = useMemo(
    () => columnIds.map((id) => catalogById.get(id)).filter((c): c is ColumnDefinition => c != null),
    [columnIds, catalogById],
  );

  // The issue set the header's `select` filter options are drawn from.
  const filterSourceIssues = isHierarchy ? hierarchyAll : flatIssues;

  // Child lookup for the Percent Complete breakdown modal — resolves `reportingHierarchy.childKeys`
  // against the full loaded set (present in every mode), so the modal works in flat/hierarchy/grouped.
  const getPercentChildren = useMemo(
    () => makeGetChildren(filterSourceIssues as unknown as IssueOrRelease[]),
    [filterSourceIssues],
  );

  // Flat rows: filter + sort. Each row is a plain issue (depth 0, no tree decoration).
  const flatRows = useMemo(
    () =>
      applyView(flatIssues, columns, filters, sort).map<HierarchyRow>((issue) => ({
        issue,
        depth: 0,
        hasChildren: false,
        childKeys: [],
      })),
    [flatIssues, columns, filters, sort],
  );

  // Hierarchy rows: filter the full set, then depth-first flatten from surviving roots; column sort
  // (if any) orders within siblings (design §4); collapsed rows hide their descendants.
  const hierarchyRows = useMemo(() => {
    const filteredAll = applyFilters(hierarchyVisible, columns, filters);
    const roots = applyFilters(hierarchyRoots, columns, filters);
    // A `tree` sort nests by the reporting hierarchy; an asc/desc sort on a column orders within
    // siblings (design §4). Absent an explicit column sort, siblings default to Jira Rank order
    // (design.md: "depth-first by parent chain, then by rank within siblings").
    const sortColumn =
      sort && sort.dir !== 'tree' && sort.dir !== 'rank' ? (columns.find((c) => c.id === sort.columnId) ?? null) : null;
    const compareSiblings = sortColumn
      ? (a: TableIssue, b: TableIssue) =>
          (sort!.dir === 'desc' ? -1 : 1) * sortColumn.compare(sortColumn.getValue(a), sortColumn.getValue(b))
      : compareRank;
    return buildHierarchyRows({ roots, allIssues: filteredAll, collapsedKeys, compareSiblings });
  }, [hierarchyVisible, hierarchyRoots, columns, filters, sort, collapsedKeys]);

  const rows = isHierarchy ? hierarchyRows : flatRows;

  // A hierarchy range can be a single level (Epic -> Epic), which is a hierarchy sort over rows that
  // can never nest: `isHierarchy` is true, but nothing has children. The caret column only earns its
  // width when some row actually has a caret for the others to align against, so hold the slot open
  // only then — otherwise every row indents by 1.25rem to align with nothing.
  const anyExpandable = useMemo(() => (isHierarchy ? rows.some((row) => row.hasChildren) : false), [isHierarchy, rows]);

  // --- Phase 3 grouping ------------------------------------------------------
  // Grouping and hierarchy are mutually exclusive (design/tree-column-brainstorm §3): grouping only
  // applies in flat ordering, and `isHierarchy` is already false whenever a group is active.
  //
  // Date-bucket grouping (spec/012-table-and-grouper/date-bucket-grouping.md): grouping/cross-tab
  // code (`groupIssues`, `getAxisValues`, `buildGrid`) all key on a column's exact `getValue`, which
  // for a date/datetime column is a full timestamp — nearly one group per issue. Rather than teach
  // those generic engines about dates, a date-typed group column is wrapped into a bucket-label
  // column here (the ONLY place the wrapping happens), so downstream grouping code needs no changes.
  // An unset granularity defaults to 'day' for date columns so old saved links (no granularity yet)
  // don't regress to raw-timestamp grouping; non-date columns are returned unwrapped.
  const resolveGroupColumn = (id: string | null, granularityRaw: string): ColumnDefinition | null => {
    const base = id ? (catalogById.get(id) ?? null) : null;
    if (!base || base.filter?.kind !== 'date') return base;
    const granularity = (DATE_GRANULARITIES as string[]).includes(granularityRaw)
      ? (granularityRaw as DateGranularity)
      : 'day';
    return bucketedDateColumn(base, granularity);
  };
  const groupColColumn = resolveGroupColumn(groupByCol, groupByColGranularityRaw);
  // A column (→) group alone still renders as a cross-tab, with every issue in a single row.
  const groupColumn =
    resolveGroupColumn(groupBy, groupByGranularityRaw) ?? (groupColColumn ? ALL_ISSUES_ROW_COLUMN : null);
  // 2D cross-tab needs both group columns (and flat ordering); 1D needs only the row group column.
  const is2D = groupColumn != null && groupColColumn != null && !isHierarchy;
  const isGrouped = groupColumn != null && !is2D && !isHierarchy;

  // When 1D-grouped, the grouped field becomes the leading LABEL column (design §7 / mockup
  // preview-3-grouped.png): pull it to the front so its header sits first and its group-header cell
  // holds the caret + group label + member count. Every other shown column keeps its order behind it.
  // Flat, hierarchy, and 2D layouts keep the plain shown-column order (displayColumns === columns).
  const displayColumns = useMemo<ColumnDefinition[]>(
    () => (isGrouped && groupColumn ? [groupColumn, ...columns.filter((c) => c.id !== groupColumn.id)] : columns),
    [isGrouped, groupColumn, columns],
  );

  // Which shown columns are measures (aggregated per group): shown minus identity minus grouped
  // col(s). In 2D BOTH grouped fields drop out (design §7).
  const measureColumnIds = useMemo(
    () => new Set(selectMeasureColumns(columns, groupColumn, is2D ? groupColColumn : null).map((c) => c.id)),
    [columns, groupColumn, groupColColumn, is2D],
  );

  // Cross-tab measures (ordered): shown columns minus identity minus both grouped fields. When that
  // leaves nothing (e.g. only the "Icon & Summary" identity column is shown), fall back to the shown
  // identity columns themselves so each cell still shows a value labeled with its field +
  // aggregation (design issue: an all-identity cross-tab must not collapse to zero rows).
  const crossTabMeasures = useMemo(() => {
    if (!is2D || !groupColumn || !groupColColumn) return [];
    const measures = selectMeasureColumns(columns, groupColumn, groupColColumn);
    const excluded = new Set([groupColumn.id, groupColColumn.id]);
    const identityFallback = columns.filter((c) => c.isIdentity && !excluded.has(c.id));
    return effectiveMeasures(measures, identityFallback);
  }, [is2D, columns, groupColumn, groupColColumn]);

  // Build the cross-tab from the filtered flat issue set (design §7 — reuse the cartesian axis/grid).
  const crossTab = useMemo<CrossTab | null>(() => {
    if (!is2D || !groupColumn || !groupColColumn) return null;
    const filtered = applyFilters(flatIssues, columns, filters);
    return buildCrossTab(filtered, groupColumn, groupColColumn);
  }, [is2D, groupColumn, groupColColumn, flatIssues, columns, filters]);

  // Filter → group → order groups → sort members within each group by the active column sort.
  const groups = useMemo(() => {
    if (!isGrouped || !groupColumn) return [];
    const filtered = applyFilters(flatIssues, columns, filters);
    let result = groupIssues(filtered, groupColumn);
    result = sortGroups(result, groupSort, columns, aggregationOverrides);
    if (sort) {
      const sortColumn = columns.find((c) => c.id === sort.columnId) ?? null;
      if (sortColumn) {
        result = result.map((g) => ({ ...g, members: applySort(g.members, sortColumn, sort.dir) }));
      }
    }
    return result;
  }, [isGrouped, groupColumn, flatIssues, columns, filters, groupSort, aggregationOverrides, sort]);

  const setColumnFilter = (columnId: string, value: FilterValue | undefined) => {
    const next = { ...filters };
    if (value == null) delete next[columnId];
    else next[columnId] = value;
    filtersObs.value = next;
  };

  const handleRemoveColumn = (columnId: string) => {
    writeColumns(removeColumn(columnIds, columnId));
    if (sort?.columnId === columnId) setSort(null);
    setColumnFilter(columnId, undefined);
  };

  // Column reordering. Move-left/right (keyboard-accessible menu) and pointer drag both resolve to
  // the same primitive: compute source/target ids in the *displayed* order, then reorder the
  // PERSISTED `columnIds` (not the transient `displayColumns`, which pulls the grouped field to the
  // front). reorderColumn inserts source just-before target, so re-applying the group-front pull
  // afterward keeps the grouped label column pinned regardless of the underlying persisted order.
  const reorderPersisted = (sourceId: string, targetId: string | null) => {
    writeColumns(reorderColumn(columnIds, sourceId, targetId));
  };
  const moveColumnLeft = (colIndex: number) => {
    const source = displayColumns[colIndex];
    const target = displayColumns[colIndex - 1];
    if (source && target) reorderPersisted(source.id, target.id);
  };
  const moveColumnRight = (colIndex: number) => {
    const source = displayColumns[colIndex];
    if (!source) return;
    // Insert just-before the column two slots to the right (or append when the right neighbor is last).
    reorderPersisted(source.id, displayColumns[colIndex + 2]?.id ?? null);
  };

  const [draggedColumnId, setDraggedColumnId] = useState<string | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const handleColumnDrop = (targetId: string) => {
    if (draggedColumnId && draggedColumnId !== targetId) reorderPersisted(draggedColumnId, targetId);
    setDraggedColumnId(null);
    setDragOverColumnId(null);
  };

  const toggleCollapse = (key: string | undefined) => {
    if (key == null) return;
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroupExpanded = (key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const setColumnAggregation = (columnId: string, value: AggregationId) => {
    writeColumns(columnIds, { ...aggregationOverrides, [columnId]: value });
  };

  const setColumnFormat = (columnId: string, value: DateFormat) => {
    columnsObs.value = setEntryFormat(columnEntries, columnId, value);
  };

  // Save Order and colors. An arranged order keeps the saved places of values not loaded right now
  // (see `mergeValueOrder`) unless the user reset to default. Colours arrive complete: the modal
  // starts from every saved colour, loaded or not.
  const setColumnOrderAndColors = (columnId: string, { valueOrder, valueColors: colors, isReset }: OrderAndColors) => {
    const order = valueOrder && !isReset ? mergeValueOrder(valueOrder, valueOrders[columnId]) : valueOrder;
    columnsObs.value = setEntryValueSettings(columnEntries, columnId, { valueOrder: order, valueColors: colors });
  };

  // The open Order and colors editor's column, and its loaded values with an issue each (Status's
  // default colour reads the issue's status category).
  const orderAndColorsColumn = orderAndColorsColumnId ? (catalogById.get(orderAndColorsColumnId) ?? null) : null;
  const orderAndColorsByValue = useMemo(
    () =>
      orderAndColorsColumn ? issuesByValue(orderAndColorsColumn, filterSourceIssues) : new Map<string, TableIssue[]>(),
    [orderAndColorsColumn, filterSourceIssues],
  );

  const showStats = isHierarchy && FEATURE_HISTORICALLY_ADJUSTED_ESTIMATES();

  return (
    // Keep this div even with no classes on it — TABLE_STYLES below is scoped to its `data-testid`.
    // A flex column so the table wrapper can shrink to the height the shell hands this report and
    // scroll itself (see TABLE_STYLES). Inline rather than Tailwind: precompiled CSS (see above).
    <div
      data-testid="table-report"
      style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}
    >
      <style>{TABLE_STYLES}</style>
      {/* The PRIMARY controls (Rows / Group by / 2D dimension / Fields axis / Add column) live in the
          shared Report-type control row via <TableReportControls /> — they write the same route-data
          keys this body reads, so the two stay in sync. Group ordering used to have its own "Order
          groups" dropdown (+ Expand all/Collapse all buttons) here, but ordering fully duplicated
          clicking a column header (which drives the same `groupSort` state — design/grouped-column-
          sort brainstorm), and expand/collapse-all had no other consumer, so both were removed —
          each group's own caret (rendered per-row in the body) is the only expand/collapse affordance
          now. */}

      {showStats && (
        <Stats
          primaryIssuesOrReleasesObs={
            primaryIssuesOrReleasesObs as unknown as React.ComponentProps<typeof Stats>['primaryIssuesOrReleasesObs']
          }
        />
      )}

      <>
        {is2D && crossTab && groupColumn && groupColColumn ? (
          <CrossTabTable
            crossTab={crossTab}
            rowColumn={groupColumn}
            colColumn={groupColColumn}
            measures={crossTabMeasures}
            fieldAxis={fieldAxis}
            showRowTotals={showRowTotals}
            showColTotals={showColTotals}
            overrides={aggregationOverrides}
            onAggregationChange={setColumnAggregation}
            dateFormats={dateFormats}
            onFormatChange={setColumnFormat}
            onRemoveColumn={handleRemoveColumn}
            onShowIssues={showIssues}
            valueOrders={valueOrders}
            valueColors={valueColors}
            onEditOrderAndColors={setOrderAndColorsColumnId}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  {displayColumns.map((column, colIndex) => {
                    const active = isFilterActive(filters[column.id]);
                    // While grouped, a header's sort arrow/click acts on the GROUP order (design:
                    // grouped-column-sort brainstorm) rather than row order — the aggregated value is
                    // what's actually shown at the (default collapsed) group-header level, so sorting
                    // rows within a group is invisible for any aggregated measure. The pinned grouped
                    // column orders groups by label; every other shown column orders groups by its own
                    // aggregated value (reusing the same `groupSort` the "Order groups" control writes).
                    const columnSortMode: SortMode | null = isGrouped
                      ? groupColumn && column.id === groupColumn.id
                        ? groupSort.by === 'label'
                          ? groupSort.dir
                          : null
                        : typeof groupSort.by !== 'string' && groupSort.by.columnId === column.id
                          ? groupSort.dir
                          : null
                      : sort?.columnId === column.id
                        ? sort.dir
                        : null;
                    // The first column is the row-label column and freezes on horizontal scroll, so its
                    // header is the sticky corner (top + left); the rest only stick to the top.
                    const headerStyle = colIndex === 0 ? stickyCornerStyle(0, 0) : stickyHeaderStyle();
                    // The grouped label column is pinned to the front (design §7), so it isn't reorderable;
                    // every other shown column can move. Move-left stops at the first movable slot.
                    const isPinnedGroup = isGrouped && groupColumn != null && column.id === groupColumn.id;
                    const firstMovableIndex = isGrouped ? 1 : 0;
                    const canMoveLeft = !isPinnedGroup && colIndex > firstMovableIndex;
                    const canMoveRight = !isPinnedGroup && colIndex < displayColumns.length - 1;
                    // Numeric columns (real number fields + Estimation day-count columns) right-align
                    // per the enterprise data-table convention; the header matches its column's alignment.
                    const numeric = isNumericColumn(column);
                    return (
                      <th
                        key={column.id}
                        data-column-id={column.id}
                        data-drag-over={dragOverColumnId === column.id ? 'true' : undefined}
                        data-dragging={draggedColumnId === column.id ? 'true' : undefined}
                        className={`p-2 align-bottom ${numeric ? 'text-right' : 'text-left'}`}
                        style={headerStyle}
                        onDragOver={
                          isPinnedGroup
                            ? undefined
                            : (e) => {
                                if (!draggedColumnId || draggedColumnId === column.id) return;
                                e.preventDefault();
                                if (dragOverColumnId !== column.id) setDragOverColumnId(column.id);
                              }
                        }
                        onDragLeave={() => setDragOverColumnId((cur) => (cur === column.id ? null : cur))}
                        onDrop={
                          isPinnedGroup
                            ? undefined
                            : (e) => {
                                e.preventDefault();
                                handleColumnDrop(column.id);
                              }
                        }
                      >
                        <div
                          className={`group flex items-center ${numeric ? 'justify-end' : ''}`}
                          style={{ position: 'relative' }}
                        >
                          {!isPinnedGroup && (
                            <span
                              role="button"
                              aria-label={`Drag ${column.label} column to reorder`}
                              data-testid="table-header-drag-handle"
                              draggable
                              tabIndex={0}
                              onDragStart={(e) => {
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', column.id);
                                setDraggedColumnId(column.id);
                              }}
                              onDragEnd={() => {
                                setDraggedColumnId(null);
                                setDragOverColumnId(null);
                              }}
                              style={{
                                position: 'absolute',
                                left: '-11px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                cursor: 'grab',
                                userSelect: 'none',
                                lineHeight: 1,
                                letterSpacing: '-3px',
                                color: '#626f86',
                              }}
                            >
                              ⋮⋮
                            </span>
                          )}
                          <button
                            type="button"
                            className={`font-semibold cursor-pointer hover:underline ${numeric ? 'text-right' : 'text-left'}`}
                            data-testid="table-header-sort"
                            // Tree-capable columns cycle Hierarchy → A→Z → Z→A → Rank; others cycle
                            // asc/desc/none. While grouped, every column instead cycles the GROUP order
                            // (asc/desc, falling back to the default label order) via `groupSort`.
                            onClick={() => {
                              if (isGrouped) {
                                const target: GroupSort['by'] =
                                  groupColumn && column.id === groupColumn.id ? 'label' : { columnId: column.id };
                                setGroupSort((prev) => cycleGroupSort(prev, target));
                                return;
                              }
                              setSort((column.isTree ? cycleTreeSort : cycleSort)(sort, column.id));
                            }}
                          >
                            {column.label}
                            {columnSortMode === 'tree' ? (
                              <HierarchySortGlyph />
                            ) : columnSortMode === 'asc' ? (
                              ' ▲'
                            ) : columnSortMode === 'desc' ? (
                              ' ▼'
                            ) : (
                              ''
                            )}
                          </button>
                          <ColumnHeaderMenu
                            column={column}
                            filterValue={filters[column.id]}
                            onFilterChange={(value) => setColumnFilter(column.id, value)}
                            onRemove={() => handleRemoveColumn(column.id)}
                            filterOptions={
                              column.filter?.kind === 'select' ? distinctValues(column, filterSourceIssues) : undefined
                            }
                            isActive={active}
                            sortMode={columnSortMode}
                            disableTreeSort={isGrouped}
                            onSortChange={(mode) => {
                              if (isGrouped) {
                                if (mode !== 'asc' && mode !== 'desc') return;
                                const target: GroupSort['by'] =
                                  groupColumn && column.id === groupColumn.id ? 'label' : { columnId: column.id };
                                setGroupSort({ by: target, dir: mode });
                                return;
                              }
                              setSort(mode == null ? null : { columnId: column.id, dir: mode });
                            }}
                            aggregationOverride={aggregationOverrides[column.id]}
                            onAggregationChange={
                              measureColumnIds.has(column.id)
                                ? (value) => setColumnAggregation(column.id, value)
                                : undefined
                            }
                            aggregationActive={isGrouped}
                            format={dateFormats[column.id]}
                            onFormatChange={(value) => setColumnFormat(column.id, value)}
                            onEditOrderAndColors={
                              measureColumnIds.has(column.id) && supportsOrderAndColors(column)
                                ? () => setOrderAndColorsColumnId(column.id)
                                : undefined
                            }
                            onMoveLeft={canMoveLeft ? () => moveColumnLeft(colIndex) : undefined}
                            onMoveRight={canMoveRight ? () => moveColumnRight(colIndex) : undefined}
                          />
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {isGrouped
                  ? groups.map((group) => {
                      const expanded = expandedGroups.has(group.key);
                      return (
                        <React.Fragment key={group.key}>
                          <tr className="bg-neutral-101 border-t border-neutral-301" data-testid="table-group-header">
                            {displayColumns.map((column) => {
                              // The grouped field is pulled to the FRONT as the label column: its cell holds
                              // the caret + group label + member count (design §7 / mockup preview-3-grouped).
                              if (groupColumn && column.id === groupColumn.id) {
                                // Identity/tree columns (Icon & Summary, Summary, Issue key) represent a
                                // single issue per group in practice, so reuse the column's own `render`
                                // (the same one normal rows use) to get its link — the hover-reveal summary
                                // link, or the key link — instead of the plain formatted `group.label`.
                                // Non-identity groupings (status, team, project, …) keep `group.label` since
                                // there's no single issue to link to.
                                const label =
                                  groupColumn.isIdentity && groupColumn.isTree
                                    ? groupColumn.render(groupColumn.getValue(group.members[0]), {
                                        issue: group.members[0],
                                        depth: 0,
                                        isGroupHeader: true,
                                        allIssues: filterSourceIssues,
                                      })
                                    : group.label;
                                return (
                                  <td key={column.id} className="p-2 align-top" style={frozenLabelStyle()}>
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        className="cursor-pointer w-4 text-neutral-801"
                                        data-testid="table-group-caret"
                                        aria-expanded={expanded}
                                        aria-label={expanded ? 'Collapse group' : 'Expand group'}
                                        onClick={() => toggleGroupExpanded(group.key)}
                                      >
                                        {expanded ? '▼' : '▶'}
                                      </button>
                                      <span className="font-semibold">{label}</span>
                                      <span className="text-neutral-801" data-testid="table-group-count">
                                        ({group.members.length})
                                      </span>
                                    </div>
                                  </td>
                                );
                              }
                              if (measureColumnIds.has(column.id)) {
                                const aggId = effectiveAggregationId(column, aggregationOverrides[column.id]);
                                const customRender = getMeasureRenderer(column, aggId);
                                // Custom renders (e.g. the identity distinct-list, which stacks entries in a
                                // flex column) manage their own layout, so the long-list wrap style below only
                                // applies to the plain comma-joined `displayMeasureValue` string.
                                const plainContent = customRender
                                  ? null
                                  : displayMeasureValue(column, group.members, {
                                      aggregation: aggregationOverrides[column.id],
                                      dateFormat: dateFormats[column.id],
                                      valueOrder: valueOrders[column.id],
                                    });
                                const content = customRender
                                  ? customRender({
                                      members: group.members,
                                      allIssues: filterSourceIssues,
                                      onShowIssues: (title, issues) => showIssues(`${group.label}: ${title}`, issues),
                                      valueOrder: valueOrders[column.id],
                                      valueColors: valueColors[column.id],
                                    })
                                  : plainContent;
                                return (
                                  <td
                                    key={column.id}
                                    className={`p-2 align-top ${isNumericMeasure(column, aggId) ? 'text-right' : ''}`}
                                    data-testid="table-group-measure"
                                    style={plainContent != null ? longListWrapStyle(plainContent) : undefined}
                                  >
                                    {content}
                                  </td>
                                );
                              }
                              // Every other shown column is the grouped column itself in a 2D context handled
                              // above, so this is effectively unreached for 1D grouping — kept as a plain-text
                              // safety net rather than rendering nothing.
                              const identityList = distinctValues(column, group.members).join(', ');
                              return (
                                <td
                                  key={column.id}
                                  className="p-2 align-top text-neutral-801"
                                  data-testid="table-group-identity-list"
                                  style={longListWrapStyle(identityList)}
                                >
                                  {identityList}
                                </td>
                              );
                            })}
                          </tr>
                          {expanded &&
                            group.members.map((issue, index) => (
                              <tr key={`${group.key}-${issue.key ?? 'row'}-${index}`} data-testid="table-group-member">
                                {displayColumns.map((column, colIndex) => (
                                  <td
                                    key={column.id}
                                    className={`p-2 align-top pl-6 ${isNumericColumn(column) ? 'text-right' : ''}`}
                                    style={colIndex === 0 ? frozenLabelStyle() : undefined}
                                  >
                                    {column.render(column.getValue(issue), {
                                      issue,
                                      depth: 0,
                                      dateFormat: dateFormats[column.id],
                                      valueColors: valueColors[column.id],
                                      allIssues: filterSourceIssues,
                                      onEstimateBreakdown: (i) => setBreakdownIssue(i),
                                      onPercentBreakdown: (i) => setPercentBreakdownIssue(i),
                                    })}
                                  </td>
                                ))}
                              </tr>
                            ))}
                        </React.Fragment>
                      );
                    })
                  : rows.map((row, index) => (
                      <tr key={`${row.issue.key ?? 'row'}-${index}`}>
                        {displayColumns.map((column, colIndex) => {
                          const content = column.render(column.getValue(row.issue), {
                            issue: row.issue,
                            depth: row.depth,
                            dateFormat: dateFormats[column.id],
                            valueColors: valueColors[column.id],
                            allIssues: filterSourceIssues,
                            onEstimateBreakdown: (issue) => setBreakdownIssue(issue),
                            onPercentBreakdown: (issue) => setPercentBreakdownIssue(issue),
                          });
                          const isTreeCell = column.isTree && isHierarchy && column.id === activeTreeId;
                          return (
                            <td
                              key={column.id}
                              className={`p-2 align-top ${isNumericColumn(column) ? 'text-right' : ''}`}
                              style={colIndex === 0 ? frozenLabelStyle() : undefined}
                            >
                              {isTreeCell ? (
                                <div className="flex items-center gap-1" style={{ paddingLeft: row.depth * 20 }}>
                                  {row.hasChildren ? (
                                    <button
                                      type="button"
                                      className="cursor-pointer w-4 text-neutral-801"
                                      data-testid="table-tree-caret"
                                      aria-expanded={!collapsedKeys.has(row.issue.key ?? '')}
                                      aria-label={collapsedKeys.has(row.issue.key ?? '') ? 'Expand' : 'Collapse'}
                                      onClick={() => toggleCollapse(row.issue.key)}
                                    >
                                      {collapsedKeys.has(row.issue.key ?? '') ? '▶' : '▼'}
                                    </button>
                                  ) : anyExpandable ? (
                                    <span className="inline-block w-4" />
                                  ) : null}
                                  <span className="truncate">{content}</span>
                                </div>
                              ) : (
                                content
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}

        <EstimateBreakdownModal
          issue={breakdownIssue as EstimationIssue | null}
          onClose={() => setBreakdownIssue(null)}
        />
        {orderAndColorsColumn && (
          <OrderAndColorsModal
            columnLabel={orderAndColorsColumn.label}
            values={orderValues(orderAndColorsByValue.keys(), valueOrders[orderAndColorsColumn.id])}
            defaultValues={orderValues(orderAndColorsByValue.keys())}
            valueColors={valueColors[orderAndColorsColumn.id] ?? {}}
            defaultColorFor={(value) =>
              segmentColor(orderAndColorsColumn, value, orderAndColorsByValue.get(value)?.[0] ?? {})
            }
            onSave={(settings) => setColumnOrderAndColors(orderAndColorsColumn.id, settings)}
            onClose={() => setOrderAndColorsColumnId(null)}
          />
        )}
        {issueList && (
          <IssueListModal
            testId="table-issue-list-modal"
            title={issueList.title}
            issues={issueList.issues}
            onClose={() => setIssueList(null)}
          />
        )}
        {percentBreakdownIssue && (
          <PercentCompleteModal
            isOpen={!!percentBreakdownIssue}
            onClose={() => setPercentBreakdownIssue(null)}
            issue={percentBreakdownIssue as unknown as IssueOrRelease}
            childIssues={getPercentChildren(percentBreakdownIssue as unknown as IssueOrRelease)}
          />
        )}
      </>
    </div>
  );
};

/**
 * The report entry point. Wraps the data-fetching inner component in a Suspense boundary because
 * {@link useJiraIssueFields} suspends (React Query `useSuspenseQuery`).
 */
export const TableReport: React.FC<TableReportProps> = (props) => (
  <Suspense fallback={<div className="p-2">Loading table…</div>}>
    <TableReportInner {...props} />
  </Suspense>
);

export default TableReport;
