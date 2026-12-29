// @ts-ignore - can.js has loose types
import { value } from '../../can';

/**
 * The report prop bag, built from a derived-data pipeline (`vm`) and a config source (`config`).
 *
 * Extracted from `TimelineReport` so the shell and each embedded child build an *identical* bag
 * from *different* sources: the shell passes the global `routeData`, a child passes its own
 * `ChildReportConfig`. Reports themselves are unchanged — they still receive the same `*Obs`
 * observables. See spec/016-report-of-reports Phase 2.
 *
 * `config` must expose the same property names `routeData` does; anything it doesn't define simply
 * observes as `undefined`, exactly as a missing URL param does today.
 */
export const propsFor = (vm: any, config: any) => ({
  primaryIssuesOrReleasesObs: value.from(vm, 'primaryIssuesOrReleases'),
  allIssuesOrReleasesObs: value.from(vm, 'rolledupAndRolledBackIssuesAndReleases'),
  rollupTimingLevelsAndCalculationsObs: value.from(vm, 'rollupTimingLevelsAndCalculations'),
  // Every level's Timing Calculation, not just the hierarchy range's (the Table's rolled-up dates).
  issueTimingCalculationsObs: value.from(config, 'issueTimingCalculations'),
  filteredDerivedIssuesObs: value.from(vm, 'filteredDerivedIssues'),
  // `filteredDerivedIssues` with the Filters panel applied, for Flow Metrics and Time in Status.
  levelFilteredDerivedIssuesObs: value.from(vm, 'levelFilteredDerivedIssues'),
  // The rolled-up list with rows below Report on hidden by the Filters panel (spec/043). Gantt
  // expanded rows and Cards read their children from it; everything else keeps the full list.
  visibleIssuesOrReleasesObs: value.from(vm, 'visibleIssuesOrReleases'),
  // Cards report — spec/018-card-report/alt-plan.md. The issues the vm held back as "planning" are
  // exactly what its Planning card shows, so they arrive alongside the primaries rather than being
  // recomputed. No `filterRows` counterpart: the vm has already applied it to `primaryIssuesOrReleases`,
  // and Cards' second list is scoped to the child rows (`cardsChildFilterRows`).
  planningIssuesObs: value.from(vm, 'planningIssues'),
  cardsModeObs: value.bind(config, 'cardsMode'),
  cardsChildFilterRowsObs: value.bind(config, 'cardsChildFilterRows'),
  flowMetricsCycleTimeRangeObs: value.bind(config, 'flowMetricsCycleTimeRange'),
  flowMetricsStatusFilterObs: value.bind(config, 'flowMetricsStatusFilter'),
  flowMetricsIssueTypeFilterObs: value.bind(config, 'flowMetricsIssueTypeFilter'),
  flowMetricsProjectFilterObs: value.bind(config, 'flowMetricsProjectFilter'),
  flowMetricsTeamFilterObs: value.bind(config, 'flowMetricsTeamFilter'),
  timeInStatusDateRangeObs: value.bind(config, 'timeInStatusDateRange'),
  timeInStatusStatusFilterObs: value.bind(config, 'timeInStatusStatusFilter'),
  timeInStatusIssueTypeFilterObs: value.bind(config, 'timeInStatusIssueTypeFilter'),
  timeInStatusProjectFilterObs: value.bind(config, 'timeInStatusProjectFilter'),
  timeInStatusReorderObs: value.bind(config, 'timeInStatusReorder'),
  roundToObs: value.bind(config, 'roundTo'),
  groupByObs: value.bind(config, 'groupBy'),
  // All items ∩ the Report on level's range (falls back to the legacy scatter range). Read-only.
  dateRangeStartObs: value.from(config, 'effectiveDueDateStart'),
  dateRangeEndObs: value.from(config, 'effectiveDueDateEnd'),
  primaryIssueTypeObs: value.bind(config, 'primaryIssueType'),
  breakdownObs: value.bind(config, 'primaryReportBreakdown'),
  colorByObs: value.bind(config, 'colorBy'),
  showPercentCompleteObs: value.bind(config, 'showPercentComplete'),
  // Table report persisted view state — spec/012-table-and-grouper Phase 5.
  tableColumnsObs: value.bind(config, 'tableColumns'),
  tableSortColumnObs: value.bind(config, 'tableSortColumn'),
  tableSortDirObs: value.bind(config, 'tableSortDir'),
  tableFiltersObs: value.bind(config, 'tableFilters'),
  tableGroupByObs: value.bind(config, 'tableGroupBy'),
  tableGroupByColObs: value.bind(config, 'tableGroupByCol'),
  tableGroupByGranularityObs: value.bind(config, 'tableGroupByGranularity'),
  tableGroupByColGranularityObs: value.bind(config, 'tableGroupByColGranularity'),
  tableFieldAxisObs: value.bind(config, 'tableFieldAxis'),
  tableShowRowTotalsObs: value.bind(config, 'tableShowRowTotals'),
  tableShowColTotalsObs: value.bind(config, 'tableShowColTotals'),
  // Custom reports — spec/045-vibe-coded-reports. They get the raw issues the Sources load (not the
  // vm's derived ones) and read their `report.html` from the open saved report's work item.
  rawIssuesRequestDataObs: value.from(config, 'rawIssuesRequestData'),
  savedReportIdObs: value.from(config, 'report'),
});

// The key set this produces is pinned by `reportProps.test.ts`. The expected list lives in the test
// rather than here on purpose: a guard kept beside the thing it guards gets "fixed" in the same edit
// that broke it.
