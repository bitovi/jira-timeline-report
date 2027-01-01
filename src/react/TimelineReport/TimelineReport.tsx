import type { FC, ComponentType } from 'react';
import type { CanObservable } from '../hooks/useCanObservable';
import type { AppStorage } from '../../jira/storage/common';
import type { LinkBuilderFactory } from '../../routing/common';
import type { ReportLoadingState } from './hooks/useReportLoadingState';
import type { NormalizeIssueConfig } from '../../jira/normalized/normalize';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { value, queues } from '../../can';
import routeData from '../../canjs/routing/route-data';
import { pushStateObservable } from '../../canjs/routing/state-storage';
import { getTheme, applyThemeToCssVars, getFont, applyFontToCssVars } from '../../jira/theme';
import { useCanObservable } from '../hooks/useCanObservable';
import { useRouteData } from '../hooks/useRouteData';

import { TimelineReportViewModel } from './timeline-report-view-model';
import { useReportLoadingState as defaultUseReportLoadingState } from './hooks/useReportLoadingState';
import { ReportArea, hasStartedReport, isShowingHome } from './components/ReportArea';
import { ChooseSourcesMessage } from './components/ReportMessages';
import { reports as REPORT_TYPES } from '../../configuration/reports';
import { unsupportedReportType } from './unsupportedReportType';

import { JiraProvider } from '../services/jira';
import { queryClient } from '../services/query';

import ConnectMigrationBanner from '../ConnectMigrationBanner';
import ReportControls from '../ReportControls';
import SavedReports from '../SaveReports';
import SampleDataNotice from '../SampleDataNotice';
import SettingsSidebar from '../SettingsSidebar';
import ViewReports from '../ViewReports';
import { ReportHomeContainer } from '../ReportHome';
import ReportFooter, { reportNeedsFooterClearance } from '../ReportFooter/ReportFooter';
import PrintHeader from '../PrintHeader';

import DraftReportBar from '../reports/CustomReport/draft/DraftReportBarWrapper';
import { isDraftSearch } from '../../report-sdk/draft/protocol';
import { reportComponents } from '../reports/shellRegistry';
import { propsFor } from '../reports/reportProps';
import { ReportLayoutProvider } from '../services/report-layout';
import { CapacityOverridesProvider } from '../services/capacity-overrides';
import { StorageProvider } from '../services/storage';
import { CapacityOverrideApplier } from './components/CapacityOverrideApplier';

// Reports that own their own data instead of consuming the shell's single JQL-driven request.
const SELF_MANAGED_REPORT_TYPES = new Set(['report-of-reports']);

// Reports that read every loaded issue, not the "Report on" primaries, so zero primaries isn't empty.
const REPORT_TYPES_IGNORING_PRIMARY_ISSUES = new Set(['custom']);

// Reports that fill the viewport and scroll internally, instead of growing the page. Opt-in: every
// other report assumes `.fullish-vh` is the scroll container (print.css un-clamps it), so clamping
// the report block globally would regress them. The Table scrolls inside its own bordered wrapper so
// a wide cross-tab doesn't drag the report controls sideways with it.
const REPORT_TYPES_FILLING_HEIGHT = new Set(['auto-scheduler', 'table']);

// Every report type the shell can render. `registry.test.ts` pins these keys to `configuration/
// reports.ts`, so anything outside this list is a key no build of this app ever had — or no longer
// has. See unsupportedReportType.ts.
const KNOWN_REPORT_TYPES = Object.keys(reportComponents);

// The `routeData` default export carries placeholder (.js) types; cast the observables/props we
// read off it, mirroring the pattern in SelectCloudWrapper.tsx.
const rd = routeData as any;

export interface TimelineReportProps {
  loginComponent: { isLoggedIn: boolean; login: () => void };
  storage: AppStorage;
  linkBuilder: ReturnType<LinkBuilderFactory>;
  /**
   * See `Routing.interceptLinkClicks` — true for the embedded hosts (Connect, Forge). Optional so
   * tests and stories, which want the browser's own navigation, get it by default.
   */
  interceptLinkClicks?: boolean;
  showSidebarBranding: boolean;
  /**
   * Injectable for tests (default-prop dependency injection) — defaults to the real routeData-backed
   * hook. Tests pass a fake to drive any loading/progress/error state without a backend. See
   * spec/011-react-rewrite/testing/explore.md (Approach F).
   */
  useReportLoadingState?: () => ReportLoadingState;
}

/**
 * The app shell, ported from the `<timeline-report>` StacheElement to React. Owns the report-page
 * scaffold, the derived-data pipeline (via {@link TimelineReportViewModel}), the report hosts, and
 * the view-state selection (via {@link ReportArea}). Reports/chrome are unchanged: they still receive
 * `value.from(vm, …)` / `value.bind(routeData, …)` observable props (Option A — see rewrite-plan.md).
 * `routeData` stays CanJS until its own keystone migration.
 */
export const TimelineReport: FC<TimelineReportProps> = ({
  loginComponent,
  storage,
  linkBuilder,
  interceptLinkClicks,
  showSidebarBranding,
  useReportLoadingState = defaultUseReportLoadingState,
}) => {
  // The derived-data pipeline (a CanJS ObservableObject) — created once. Reports observe it.
  // Typed `any` so `value.from(vm, …)` accepts it (can.d.ts types the first arg loosely, the same
  // way `routeData` is untyped).
  const vm: any = useMemo(() => new TimelineReportViewModel(), []);

  // Loading/progress/error state. Injectable (default = real hook); called UNCONDITIONALLY so the
  // default-prop-injected function obeys the rules of hooks.
  const loadingState = useReportLoadingState();

  // --- observed route/login state that drives which view renders ---
  const isLoggedIn = useCanObservable(routeData.isLoggedInObservable as unknown as CanObservable<boolean>);
  const [jql] = useRouteData<string>('jql');
  const [primaryReportType] = useRouteData<string>('primaryReportType');
  const [primaryIssueType] = useRouteData<string>('primaryIssueType');
  // The open saved report's record, which seeds the report-of-reports document tree. `reportsData`
  // is populated before React mounts whenever `?report=` is present (shared/main-helper.js), and is
  // briefly absent for a just-created report — the provider treats that as "unknown", not "empty".
  const openReportObs = useMemo(() => value.from<any>(rd, 'reportData'), []);
  const openReport = useCanObservable(openReportObs);

  const reportIssueCountObs = useMemo(() => value.from<number>(vm, 'reportIssueCount'), [vm]);
  const reportIssueCount = useCanObservable(reportIssueCountObs) ?? 0;

  const showingConfiguration = isLoggedIn;

  // Mirror the StacheElement's `updateFullishHeightSection` — set the `--fullish-document-top`
  // CSS var from the `.fullish-vh` element's page position, on mount + load + resize.
  useEffect(() => {
    updateFullishHeightSection();
    window.addEventListener('load', updateFullishHeightSection);
    window.addEventListener('resize', updateFullishHeightSection);
    return () => {
      window.removeEventListener('load', updateFullishHeightSection);
      window.removeEventListener('resize', updateFullishHeightSection);
    };
  }, []);

  // Mirror the StacheElement's `connected()` — apply the saved theme to CSS vars on mount so the
  // stored theme takes effect immediately, instead of only once the user tweaks the Theme panel.
  // Colors and font are separate storage keys, so they resolve independently; a failure in one must
  // not stop the other from applying.
  useEffect(() => {
    getTheme(storage)
      .then(applyThemeToCssVars)
      .catch((error) => console.error('Something went wrong getting the theme', error));

    getFont(storage)
      .then(applyFontToCssVars)
      .catch((error) => console.error('Something went wrong getting the font', error));
  }, [storage]);

  // Report props — the same `*Obs` contract the StacheElement passed. Built once (vm/routeData are
  // stable) so reports don't resubscribe on every shell render. The shell's source is the global
  // `routeData`; embedded children build the same bag from their own config (spec/016 Phase 2).
  const baseProps = useMemo(() => propsFor(vm, routeData), [vm]);

  // The last team configuration as saved, before any what-if override is layered on. Kept so an
  // override can be recomputed from a clean base instead of wrapping an already-wrapped config.
  const baseNormalizeOptionsRef = useRef<Partial<NormalizeIssueConfig> | null>(null);
  // Bumped alongside the ref: a live override has to be re-wrapped onto the new base, or the save
  // silently drops it from the pipeline while the row still reads dirty.
  const [baseNormalizeOptionsVersion, setBaseNormalizeOptionsVersion] = useState(0);

  const onUpdateTeamsConfiguration = useCallback(({ fields, ...configuration }: any) => {
    // A save that could not derive its config passes `{}` (see useSaveAllTeamData's guards), so
    // `fields` is undefined. Writing that through clears `fieldsToRequest`, which makes
    // `getRawIssues` return undefined and leaves the report on `derivedIssuesPromise`'s
    // never-settling promise — a spinner that can never clear. Keep the last known-good config
    // instead; the report stays on the data it already has. See spec/015-field-selection.
    if (!fields) {
      console.warn(
        [
          'onUpdateTeamsConfiguration (TimelineReport):',
          'Ignoring a team configuration update that carried no fields.',
          'The report keeps its previous configuration.',
        ].join('\n'),
      );
      return;
    }

    baseNormalizeOptionsRef.current = configuration;
    setBaseNormalizeOptionsVersion((version) => version + 1);

    queues.batch.start();
    rd.fieldsToRequest = fields;
    rd.normalizeOptions = configuration;
    queues.batch.stop();
  }, []);

  const readNormalizeOptions = useCallback(() => rd.normalizeOptions as Partial<NormalizeIssueConfig> | undefined, []);
  const writeNormalizeOptions = useCallback((config: Partial<NormalizeIssueConfig>) => {
    rd.normalizeOptions = config;
  }, []);

  // The report type the config actually asked for, when this build cannot render it. Derived through
  // a CanJS observation rather than a `useQueryParams` subscription so the shell re-renders only when
  // this string changes — subscribing the root to every URL change would re-render the whole tree on
  // things like a compare-slider drag. Tracks both sources the helper reads (the search string and
  // the open saved report), so switching report type clears the message.
  const unsupportedReportTypeObs = useMemo(
    () =>
      value.returnedBy<string | undefined>(() =>
        unsupportedReportType({
          urlParams: new URLSearchParams(pushStateObservable.value as string),
          savedReport: rd.reportData,
          knownReportTypes: KNOWN_REPORT_TYPES,
        }),
      ),
    [],
  );
  const deadReportType = useCanObservable(unsupportedReportTypeObs);

  const PrimaryReport = primaryReportType ? reportComponents[primaryReportType] : undefined;

  const fillsHeight = REPORT_TYPES_FILLING_HEIGHT.has(primaryReportType);

  const selfManagesData = SELF_MANAGED_REPORT_TYPES.has(primaryReportType);

  // Home is the landing page, not "any report with no JQL": once the user leaves it to build a
  // report, a missing JQL shows the "choose sources" prompt with the controls visible, so changing
  // the report type can't strand them on home. Session state, not URL state — the default report
  // type is dropped from the URL, so a Gantt with no JQL has the same URL as a first visit. A link
  // that names a report type counts as already started.
  const [startedReportFlag, setStartedReport] = useState(() =>
    new URL(window.location.href).searchParams.has('primaryReportType'),
  );
  // An open saved report counts too (see `hasStartedReport`). Derived from the URL rather than
  // stored, so it follows every navigation, and Home (which drops `report`) still clears it.
  const urlSearch = useCanObservable(pushStateObservable as unknown as CanObservable<string>);
  const startedReport = hasStartedReport(startedReportFlag, urlSearch ?? '');
  const startReport = useCallback(() => setStartedReport(true), []);
  // The sidebar's New Report link navigates to a blank report itself; this does the rest of home's
  // "Create new report" (see `createHomeActions`). Sources is also in the link's URL, but set here
  // too in case the host's navigation lands after this runs.
  const startNewReport = useCallback(() => {
    setStartedReport(true);
    rd.showSettings = 'SOURCES';
  }, []);

  // Home has its own way into each report type, so the controls row (report type picker, view
  // settings) would only be noise above it. Hidden rather than unmounted, so the controls keep their
  // state for when a report opens.
  const showingHome = isShowingHome({
    jql,
    isLoggedIn,
    selfManagesData,
    unsupportedReportType: deadReportType,
    startedReport,
  });

  const ReportControlsAny = ReportControls as ComponentType<any>;

  return (
    // Storage for everything below — the report body and the control row read feature flags from it
    // (`useFeatures`). A few subtrees still wrap their own provider from when they were separate
    // roots; the nearest one wins and they all hold this same `storage`.
    <StorageProvider storage={storage}>
      <CapacityOverridesProvider onTeamDataSaved={onUpdateTeamsConfiguration}>
        <CapacityOverrideApplier
          baseRef={baseNormalizeOptionsRef}
          baseVersion={baseNormalizeOptionsVersion}
          readNormalizeOptions={readNormalizeOptions}
          writeNormalizeOptions={writeNormalizeOptions}
        />
        {/* Holds the report-of-reports document tree. Mounted here because its consumers are sibling
          subtrees: the report body below renders it, and SaveReports persists it (spec/016 Phase 3). */}
        <ReportLayoutProvider savedReport={openReport}>
          {showingConfiguration && (
            <div
              id="timeline-configuration"
              className="app-chrome-hidden border-gray-100 border-r border-neutral-301 relative block bg-white shrink-0"
            >
              <SettingsSidebar
                showSidebarBranding={showSidebarBranding}
                linkBuilder={linkBuilder}
                interceptLinkClicks={interceptLinkClicks}
                onUpdateTeamsConfiguration={onUpdateTeamsConfiguration}
                onNewReport={startNewReport}
              />
            </div>
          )}

          <div className="fullish-vh pl-4 pr-4 flex flex-1 flex-col overflow-y-auto relative">
            {/* Forge only — the one-time Connect→KVS copy. See spec/021-forge/resolver-storage/migration-option.plan.md. */}
            <div id="connect-migration-banner" className="app-chrome-hidden">
              <ConnectMigrationBanner storage={storage} jira={rd.jiraHelpers} />
            </div>

            <div id="view-reports" className="app-chrome-hidden">
              <ViewReports
                linkBuilder={linkBuilder}
                interceptLinkClicks={interceptLinkClicks}
                onBackButtonClicked={() => {
                  rd.showSettings = '';
                }}
                onStartReport={startReport}
              />
            </div>

            <div id="sample-data-notice" className="app-chrome-hidden pt-4">
              <SampleDataNotice
                shouldHideNoticeObservable={routeData.isLoggedInObservable as unknown as CanObservable<boolean>}
                onLoginClicked={() => loginComponent.login()}
              />
            </div>

            {/* A custom report being written in a local file. Outside the report area, which is empty until the issues load. */}
            {isDraftSearch(urlSearch ?? '') && (
              <div id="draft-report" className="app-chrome-hidden">
                <DraftReportBar onLogin={() => loginComponent.login()} />
              </div>
            )}

            <div id="saved-reports" className="py-4">
              <SavedReports
                queryParamObservable={pushStateObservable as unknown as CanObservable<string>}
                storage={storage}
                linkBuilder={linkBuilder}
                interceptLinkClicks={interceptLinkClicks}
                shouldShowReportsObservable={routeData.isLoggedInObservable as unknown as CanObservable<boolean>}
                onViewReportsButtonClicked={() => {
                  rd.showSettings = 'REPORTS';
                }}
              />
            </div>

            <div
              id="report-controls"
              className={`app-chrome-hidden ${showingHome ? 'hidden' : 'flex'} flex-wrap gap-x-1 gap-y-2 @container/controls`}
            >
              {/* Wrapped in the same QueryClient + JiraProvider as the report body (below) so controls
              that fetch Jira data — e.g. the Table report's TableReportControls calling
              useJiraIssueFields — work here too. queryClient is a shared singleton, so the fields
              query is deduped with the body rather than fetched twice. */}
              <QueryClientProvider client={queryClient}>
                <JiraProvider jira={rd.jiraHelpers}>
                  <ReportControlsAny rolledupAndRolledBackIssuesAndReleasesObs={baseProps.allIssuesOrReleasesObs} />
                </JiraProvider>
              </QueryClientProvider>
            </div>

            <ReportArea
              loadingState={loadingState}
              isLoggedIn={isLoggedIn}
              jql={jql}
              primaryIssueType={primaryIssueType}
              primaryIssuesCount={reportIssueCount}
              selfManagesData={selfManagesData}
              ignoresPrimaryIssues={REPORT_TYPES_IGNORING_PRIMARY_ISSUES.has(primaryReportType)}
              unsupportedReportType={deadReportType}
              fillsHeight={fillsHeight}
              home={
                <ReportHomeContainer
                  storage={storage}
                  linkBuilder={linkBuilder}
                  interceptLinkClicks={interceptLinkClicks}
                  onStartReport={startReport}
                />
              }
              startedReport={startedReport}
              onOpenSources={() => {
                rd.showSettings = 'SOURCES';
              }}
              setup={
                <ChooseSourcesMessage
                  reportTypeName={REPORT_TYPES.find(({ key }) => key === primaryReportType)?.name}
                  onViewAllReports={() => {
                    rd.showSettings = 'REPORTS';
                  }}
                />
              }
            >
              <div id="print-header">
                <PrintHeader />
              </div>

              {PrimaryReport && (
                // `p-2` is **the** report gutter, for every report type. It lives here because this div
                // is the report page's mount point and nothing else renders through it: a report
                // embedded in a Report of Reports goes through `ChildReport`, which renders
                // `<PrimaryReport />` bare, so it inherits none of this. Reports used to each carry
                // their own root padding and it rode along into documents, indenting every embedded
                // chart inside a layout that had already positioned it.
                //
                // One value rather than a per-type lookup: the nine reports had `p-2` (4), `p-4` (2) and
                // nothing at all (3), which is drift rather than nine decisions worth preserving. 8px is
                // the plurality and what the three most-used visual reports already used.
                //
                // `mb-10`, by contrast, stays keyed by report type — it's genuinely report-specific. See
                // `reportNeedsFooterClearance`'s own doc comment.
                //
                // `min-h-0` is load-bearing for the fill-height branch: a flex item's automatic minimum
                // size is its content, so without it the container grows past the viewport and the
                // report scrolls the page again instead of scrolling itself.
                <div
                  id="react-report-container"
                  className={[
                    'p-2',
                    reportNeedsFooterClearance(primaryReportType) ? 'mb-10' : '',
                    fillsHeight ? 'flex min-h-0 flex-1 flex-col' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <QueryClientProvider client={queryClient}>
                    <JiraProvider jira={rd.jiraHelpers}>
                      <PrimaryReport key={primaryReportType} {...baseProps} />
                    </JiraProvider>
                  </QueryClientProvider>
                </div>
              )}

              <div id="report-footer" className="sticky bottom-0 z-40">
                <ReportFooter />
              </div>
            </ReportArea>
          </div>
        </ReportLayoutProvider>
      </CapacityOverridesProvider>
    </StorageProvider>
  );
};

export default TimelineReport;

function getElementPosition(el: Element | null) {
  const rect = el?.getBoundingClientRect();
  const scrollLeft = window.pageXOffset || document.documentElement.scrollLeft;
  const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
  return { x: (rect?.left ?? 0) + scrollLeft, y: (rect?.top ?? 0) + scrollTop };
}

function updateFullishHeightSection() {
  const position = getElementPosition(document.querySelector('.fullish-vh'));
  document.documentElement.style.setProperty('--fullish-document-top', `${position.y}px`);
}
