/**
 * The custom-report SDK runtime (spec/045): what a report gets as `globalThis.ReportSDK` when its
 * manifest says `sdk.provide: "host"`. Data comes over the bridge; everything else is the app's own
 * pipeline, run inside the report's sandbox frame.
 *
 * Must stay importable where `localStorage`, cookies, the DOM and app routing state are unavailable
 * (an opaque-origin frame). `runtime.test.ts` guards that.
 */
import { deriveIssue } from '../jira/derived/derive';
import { normalizeIssue, type NormalizeIssueConfig } from '../jira/normalized/normalize';
import { withServerDefaults } from '../jira/normalized/with-server-defaults';
import { rollupAndRollback } from '../jira/rolledup-and-rolledback/rollup-and-rollback';
import { calculateReportStatuses } from '../jira/rolledup/work-status/work-status';
import { createNormalizeConfiguration } from '../react/SettingsSidebar/components/TeamConfiguration/components/Teams/shared/normalize';
import type { BridgeClient } from './bridge-client';
import { SDK_VERSION, type RawIssue, type ReportContext } from './types';

/** Builds the same normalize configuration the app uses, from the plain-JSON context. */
export function normalizeConfigFromContext(context: Pick<ReportContext, 'teamData' | 'baseUrl'>) {
  // createNormalizeConfiguration warns when there is no team data; skip it and keep app defaults.
  const teamOptions = context.teamData ? createNormalizeConfiguration(context.teamData) : {};
  return withServerDefaults({ baseUrl: context.baseUrl }, teamOptions) as Partial<NormalizeIssueConfig>;
}

export function createReportRuntime(bridge: BridgeClient) {
  const getContext = () => bridge.request<ReportContext>({ type: 'getContext' });
  const getData = (name: string) => bridge.request<{ issues: RawIssue[] }>({ type: 'getData', name });

  return {
    version: SDK_VERSION,

    /** Raw issues for a data source declared in the report's manifest. */
    getData,
    /** The report's settings (rollup levels, team settings, compare-to, rounding). */
    getContext,
    /** Follow-up load, e.g. a drill-down. JQL must be bounded. */
    getIssues: (jql: string, options: { fields?: string[]; limit?: number } = {}) =>
      bridge.request<{ issues: RawIssue[] }>({ type: 'getIssues', jql, ...options }),

    normalizeConfigFromContext,
    normalizeIssue,
    deriveIssue,
    rollupAndRollback,
    calculateReportStatuses,

    /**
     * Raw issues → rolled-up issues with statuses, exactly as the built-in reports compute them.
     * The common case; the individual steps above are there for reports that need something else.
     */
    async loadRolledUp(name: string) {
      const [{ issues }, context] = await Promise.all([getData(name), getContext()]);
      const config = normalizeConfigFromContext(context);
      const when = new Date(context.compareTo);
      const derived = issues.map((raw) => deriveIssue(normalizeIssue(raw, config)));
      const rolledUp = rollupAndRollback(derived, config, context.rollupLevels, when);
      // @ts-expect-error rollupAndRollback's output type doesn't spell out what work-status needs
      // (same mismatch as timeline-report-view-model.js and work-status.test.ts).
      return calculateReportStatuses(rolledUp, when, context.roundTo);
    },
  };
}

export type ReportSDKRuntime = ReturnType<typeof createReportRuntime>;
