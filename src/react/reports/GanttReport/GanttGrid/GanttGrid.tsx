import React, { useMemo, useState } from 'react';
import type { CanObservable } from '../../../hooks/useCanObservable/useCanObservable';
import { useCanObservable } from '../../../hooks/useCanObservable/useCanObservable';
import { computeQuartersAndMonths } from '../../../../utils/date/compute-quarters-and-months';
import {
  QuarterAndMonthHeaders,
  TodayLine,
  GridLines,
  calculateTodayMargin,
  filterIssuesKeepingUndated,
  parseISODateRangeBoundary,
  DateRangeEmptyState,
  ColorByProvider,
  toColorBy,
} from '../../shared/timeline';
import {
  computeAxisRange,
  computeGridTemplateColumns,
  buildGanttRows,
  computeDensity,
  densityClasses,
  computeWorkTypesWithWork,
  makeGetChildren,
} from './helpers';
import { IssueRow } from './components/IssueRow';
import { GroupRow } from './components/GroupRow';
import { PercentCompleteModal } from './components/PercentCompleteModal';
import type { GroupByOption, IssueOrRelease, AncestorRef } from './types';

/** Stable no-op observable used when `dateRangeStartObs`/`dateRangeEndObs` aren't supplied (range filter disabled). */
const NO_DATE_RANGE_OBS: CanObservable<string> = {
  value: '',
  getData: () => '',
  get: () => '',
  set: () => undefined,
  on: () => undefined,
  off: () => undefined,
};

export interface GanttGridProps {
  primaryIssuesOrReleasesObs: CanObservable<IssueOrRelease[]>;
  allIssuesOrReleasesObs: CanObservable<IssueOrRelease[]>;
  /**
   * `allIssuesOrReleasesObs` with rows below Report on hidden by the Filters panel (the vm's
   * `visibleIssuesOrReleases`). Expanded rows read their children from it. Optional; defaults to
   * `allIssuesOrReleasesObs`.
   */
  visibleIssuesOrReleasesObs?: CanObservable<IssueOrRelease[]>;
  /**
   * The full, unfiltered-by-hierarchy issue set (`routeData.filteredDerivedIssues`) — used as a
   * fallback ancestor lookup for `'parent'`/`'grandparent'` grouping when an ancestor falls
   * outside `allIssuesOrReleasesObs`'s primary-type-and-below scope. Optional; defaults to none.
   */
  filteredDerivedIssuesObs?: CanObservable<AncestorRef[]>;
  groupByObs: CanObservable<GroupByOption>;
  primaryIssueTypeObs: CanObservable<string>;
  roundToObs: CanObservable<string>;
  breakdownObs: CanObservable<boolean>;
  showPercentCompleteObs: CanObservable<boolean>;
  /** `'jira'` colors bars by each item's own Jira status; anything else by dates. Optional; defaults to dates. */
  colorByObs?: CanObservable<string>;
  /**
   * `routeData.effectiveDueDateStart` — ISO `YYYY-MM-DD` lower bound of the due-date range
   * filter (shared with the Scatter Plot). Empty/omitted means unbounded on this side.
   */
  dateRangeStartObs?: CanObservable<string>;
  /**
   * `routeData.effectiveDueDateEnd` — ISO `YYYY-MM-DD` upper bound of the due-date range
   * filter (shared with the Scatter Plot). Empty/omitted means unbounded on this side.
   */
  dateRangeEndObs?: CanObservable<string>;
}

/** Stable no-op observable used when `colorByObs` isn't supplied. */
const NO_COLOR_BY_OBS: CanObservable<string> = {
  value: 'dates',
  getData: () => 'dates',
  get: () => 'dates',
  set: () => undefined,
  on: () => undefined,
  off: () => undefined,
};

/** Stable no-op observable used when `filteredDerivedIssuesObs` isn't supplied. */
const NO_DERIVED_ISSUES_OBS: CanObservable<AncestorRef[]> = {
  value: [],
  getData: () => [],
  get: () => [],
  set: () => undefined,
  on: () => undefined,
  off: () => undefined,
};

/**
 * The Gantt chart report (React). Renders a CSS grid of issue/group rows against a
 * quarter/month axis, mirroring `ScatterTimeline`'s container shape.
 *
 * Replaces [gantt-grid.js](src/canjs/reports/gantt-grid.js).
 */
export const GanttGrid: React.FC<GanttGridProps> = (props) => {
  const rawPrimaryIssues = useCanObservable(props.primaryIssuesOrReleasesObs);
  const allIssues = useCanObservable(props.allIssuesOrReleasesObs);
  const visibleIssues = useCanObservable(props.visibleIssuesOrReleasesObs ?? props.allIssuesOrReleasesObs);
  const allDerivedIssues = useCanObservable(props.filteredDerivedIssuesObs ?? NO_DERIVED_ISSUES_OBS);
  const groupBy = useCanObservable(props.groupByObs);
  const primaryIssueType = useCanObservable(props.primaryIssueTypeObs);
  const roundTo = useCanObservable(props.roundToObs);
  const breakdown = useCanObservable(props.breakdownObs);
  const showPercentComplete = useCanObservable(props.showPercentCompleteObs);
  const colorBy = toColorBy(useCanObservable(props.colorByObs ?? NO_COLOR_BY_OBS));
  const dateRangeStart = useCanObservable(props.dateRangeStartObs ?? NO_DATE_RANGE_OBS);
  const dateRangeEnd = useCanObservable(props.dateRangeEndObs ?? NO_DATE_RANGE_OBS);

  const dateRangeFilter = useMemo(
    () => ({
      from: parseISODateRangeBoundary(dateRangeStart),
      to: parseISODateRangeBoundary(dateRangeEnd),
    }),
    [dateRangeStart, dateRangeEnd],
  );
  // A range is "active" once either side is populated, even if unparseable — an invalid string
  // still means "the user set something", exactly as the Scatter Plot treats it.
  const hasDateRange = dateRangeStart !== '' || dateRangeEnd !== '';
  // Issues without a due date are always kept — the range only judges dated issues (mirrors
  // the Scatter Plot's "N without dates" vs. "N outside date range" distinction).
  const primaryIssues = useMemo(
    () => filterIssuesKeepingUndated(rawPrimaryIssues, dateRangeFilter),
    [rawPrimaryIssues, dateRangeFilter],
  );
  // The bounded window can exclude every issue — show a friendly empty state instead of a bare
  // axis with no rows. Gated on `rawPrimaryIssues` rather than the Scatter's `datedIssues`: the
  // Gantt keeps undated issues inline, so an empty result already implies no undated survivors.
  const showEmptyRangeState = hasDateRange && rawPrimaryIssues.length > 0 && primaryIssues.length === 0;

  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const isExpanded = (key: string) => expandedKeys.has(key);
  const toggle = (issue: IssueOrRelease) => {
    if (getChildren(issue).length === 0) return;
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(issue.key)) {
        next.delete(issue.key);
      } else {
        next.add(issue.key);
      }
      return next;
    });
  };

  const [modalIssue, setModalIssue] = useState<IssueOrRelease | null>(null);

  // Rows show only the children the Filters panel leaves visible; the percent-complete modal
  // explains the parent's rollup, which always counts every child.
  const getChildren = useMemo(() => makeGetChildren(visibleIssues), [visibleIssues]);
  const getAllChildren = useMemo(() => makeGetChildren(allIssues), [allIssues]);
  const { axisStart, axisEnd } = useMemo(
    () => computeAxisRange(primaryIssues, new Date(), dateRangeFilter),
    [primaryIssues, dateRangeFilter],
  );
  const qam = useMemo(() => computeQuartersAndMonths(axisStart, axisEnd), [axisStart, axisEnd]);
  const isDense = computeDensity(primaryIssues.length, breakdown);
  const extraColumns = showPercentComplete ? 1 : 0;
  const gutter = 2 + extraColumns;
  const gridTemplateColumns = useMemo(
    () => computeGridTemplateColumns(qam.months, extraColumns),
    [qam.months, extraColumns],
  );
  const rows = useMemo(
    () =>
      buildGanttRows({
        primaryIssues,
        allIssues,
        allDerivedIssues,
        groupBy,
        primaryIssueType,
        isExpanded,
        getChildren,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [primaryIssues, allIssues, allDerivedIssues, groupBy, primaryIssueType, getChildren, expandedKeys],
  );
  const todayMargin = calculateTodayMargin(new Date(), qam.firstDay, qam.lastDay);
  const workTypesWithWork = useMemo(
    () => (breakdown ? computeWorkTypesWithWork(primaryIssues) : []),
    [breakdown, primaryIssues],
  );
  const anyExpanded = expandedKeys.size > 0;
  const monthCount = qam.months.length;
  const range = { firstDay: qam.firstDay, lastDay: qam.lastDay };
  const timelineGridColumn = `${gutter + 1} / span ${monthCount}`;
  const density = densityClasses(isDense);

  const childIssues = modalIssue ? getAllChildren(modalIssue) : [];

  return (
    <ColorByProvider colorBy={colorBy}>
      <div style={{ overflow: 'hidden' }} data-testid="gantt-grid">
        {showEmptyRangeState ? (
          <DateRangeEmptyState />
        ) : (
          <div
            style={{
              display: 'grid',
              width: '100%',
              gridTemplateColumns,
              gridTemplateRows: `auto auto repeat(${rows.length}, auto)`,
            }}
          >
            <QuarterAndMonthHeaders quarters={qam.quarters} months={qam.months} columnOffset={gutter} />
            <TodayLine
              marginLeftPercent={todayMargin}
              monthCount={monthCount}
              rowCount={rows.length}
              columnOffset={gutter}
            />
            <GridLines monthCount={monthCount} rowCount={rows.length} columnOffset={gutter} />

            {rows.map((row, index) => {
              const gridRow = index + 3;
              if (row.type === 'group') {
                return <GroupRow key={`group-${row.issue.key}`} group={row.issue} gridRow={gridRow} />;
              }
              return (
                <IssueRow
                  key={row.issue.key}
                  issue={row.issue}
                  depth={row.depth}
                  isShowingChildren={row.isShowingChildren}
                  hasChildren={getChildren(row.issue).length > 0}
                  anyExpanded={anyExpanded}
                  onToggle={toggle}
                  showPercentComplete={showPercentComplete}
                  onPercentCompleteClick={setModalIssue}
                  range={range}
                  roundTo={roundTo}
                  isDense={isDense}
                  isBreakdown={breakdown}
                  workTypesWithWork={workTypesWithWork}
                  textSizeClass={density.textSize}
                  expandPaddingClass={density.expandPadding}
                  gridRow={gridRow}
                  timelineGridColumn={timelineGridColumn}
                  striped={index % 2 === 1}
                />
              );
            })}
          </div>
        )}

        {modalIssue && (
          <PercentCompleteModal
            isOpen={true}
            onClose={() => setModalIssue(null)}
            issue={modalIssue}
            childIssues={childIssues}
          />
        )}
      </div>
    </ColorByProvider>
  );
};
