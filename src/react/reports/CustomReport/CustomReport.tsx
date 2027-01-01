import type { FC } from 'react';
import type { CanObservable } from '../../hooks/useCanObservable';
import type { RollupLevelAndCalculation } from '../../../jira/shared/types';
import type { NormalizeIssueConfig } from '../../../jira/normalized/normalize';
import type { AllTeamData, ReportTheme, WorkerReportContext, WorkerReportData } from '../../../report-sdk/types';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';

// @ts-ignore - can.js has loose types
import { value } from '../../../can';
import { useCanObservable } from '../../hooks/useCanObservable';
import { REPORT_FILENAME, extractWorkerCode, readFileDeclaration } from '../../../report-sdk/host';
import { useReportFile } from './useReportFile';
import { WorkerReport } from './WorkerReport';
import { buildReportContext } from './reportContext';
import { rollUpForReport } from './rolledUp';

/** `rawIssuesRequestData` on routeData: the raw issues the report's Sources load. */
export interface RawIssuesRequestData {
  issuesPromise?: Promise<unknown[]> | unknown[];
}

export interface CustomReportProps {
  rawIssuesRequestDataObs: CanObservable<RawIssuesRequestData | undefined>;
  savedReportIdObs: CanObservable<string | undefined>;
  /** The report's settings, sent to it as its context. Absent → defaults. */
  issueTimingCalculationsObs?: CanObservable<RollupLevelAndCalculation[] | undefined>;
  /** Route data's `normalizeConfiguration`: how to read issues under the site's team settings. */
  normalizeConfigurationObs?: CanObservable<Partial<NormalizeIssueConfig> | undefined>;
  theme: ReportTheme;
  teamData: AllTeamData;
  roundToObs?: CanObservable<string | undefined>;
  /** Route data's `compareTo`, in seconds. */
  compareToObs?: CanObservable<number | undefined>;
  /** For the context's `baseUrl`. */
  serverInfoPromise?: Promise<{ baseUrl: string }>;
  /** A draft's code from a local report file (`?draft=1`), run instead of a saved report's `report.html`. */
  draftCode?: string;
}

const NONE = (value as any).with(undefined) as CanObservable<undefined>;

const useBaseUrl = (serverInfoPromise: Promise<{ baseUrl: string }> | undefined) => {
  const [baseUrl, setBaseUrl] = useState('');
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(serverInfoPromise).then(
      (info) => !cancelled && setBaseUrl(info?.baseUrl ?? ''),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [serverInfoPromise]);
  return baseUrl;
};

/** The context a worker report receives with its issues (spec/045 § 0 row 7). */
const useReportContext = (props: CustomReportProps): WorkerReportContext => {
  // Every level, not the shell's `rollupTimingLevelsAndCalculations`: that is trimmed to "Report on", which a custom
  // report has no control for but a saved one may still carry in its settings.
  const rollupLevels = useCanObservable(props.issueTimingCalculationsObs ?? NONE);
  const roundTo = useCanObservable(props.roundToObs ?? NONE);
  const compareToSeconds = useCanObservable(props.compareToObs ?? NONE);
  const baseUrl = useBaseUrl(props.serverInfoPromise);
  const { theme, teamData } = props;
  return useMemo(
    () => buildReportContext({ rollupLevels, roundTo, compareToSeconds, baseUrl, teamData, theme }),
    [rollupLevels, roundTo, compareToSeconds, baseUrl, teamData, theme],
  );
};

/** The latest settled value of `issuesPromise`; `undefined` while a new one is in flight. */
const useRawIssues = (requestData: RawIssuesRequestData | undefined): unknown[] | undefined => {
  const [issues, setIssues] = useState<unknown[] | undefined>();
  const source = requestData?.issuesPromise;

  useEffect(() => {
    let cancelled = false;
    setIssues(undefined);
    Promise.resolve(source).then(
      (value) => {
        if (!cancelled && Array.isArray(value)) setIssues(value);
      },
      // The shell already shows a failed load; there is nothing to send.
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [source]);

  return issues;
};

/** The app's rollup of exactly these issues; `undefined` until the settings it needs have loaded. */
const useReportData = (
  props: CustomReportProps,
  issues: unknown[] | undefined,
  { rollupLevels, compareTo, roundTo }: WorkerReportContext,
): WorkerReportData | undefined => {
  const config = useCanObservable(props.normalizeConfigurationObs ?? NONE);
  return useMemo(
    () =>
      issues && config && rollupLevels.length
        ? { rolledUp: rollUpForReport(issues, config, { rollupLevels, compareTo, roundTo }) }
        : undefined,
    [issues, config, rollupLevels, compareTo, roundTo],
  );
};

/**
 * The `custom` report type (spec/045-vibe-coded-reports): runs the `report.html` attached to the open saved report's
 * work item as a worker report, in the sandboxed report frame, and sends it the raw issues the report's Sources load,
 * the app's rollup of them, and the settings as its context, again whenever any of them changes.
 */
export const CustomReport: FC<CustomReportProps> = (props) => {
  const { rawIssuesRequestDataObs, savedReportIdObs, draftCode } = props;
  const reportId = useCanObservable(savedReportIdObs);
  const issues = useRawIssues(useCanObservable(rawIssuesRequestDataObs));
  const context = useReportContext(props);
  const data = useReportData(props, issues, context);

  if (draftCode !== undefined) {
    return <WorkerReport code={draftCode} issues={issues} context={context} data={data} />;
  }

  if (!reportId) {
    return (
      <SectionMessage title="Save this report first">
        A custom report runs the <code>{REPORT_FILENAME}</code> attached to its saved report's work item. Save the
        report, then attach a <code>{REPORT_FILENAME}</code> to the work item that was created for it.
      </SectionMessage>
    );
  }

  return (
    <Suspense fallback="Loading the custom report…">
      <CustomReportFile reportId={reportId} issues={issues} context={context} data={data} />
    </Suspense>
  );
};

interface RunnerProps {
  issues: unknown[] | undefined;
  context: WorkerReportContext;
  data: WorkerReportData | undefined;
}

const CustomReportFile: FC<RunnerProps & { reportId: string }> = ({ reportId, issues, context, data }) => {
  const file = useReportFile(reportId);

  if (file.kind === 'no-work-item') {
    return (
      <SectionMessage title="Custom reports need a Reports space" appearance="warning">
        This report isn't stored in a work item of its own, so there is nowhere to attach a{' '}
        <code>{REPORT_FILENAME}</code>. Move saved reports to a Reports space (Settings → Storage).
      </SectionMessage>
    );
  }

  if (file.kind === 'no-file') {
    return (
      <SectionMessage title={`Attach a ${REPORT_FILENAME}`}>
        Attach a file named <code>{REPORT_FILENAME}</code> to <strong>{file.issueKey}</strong>, then reload. It runs as
        a worker report and receives this report's issues through <code>reportSdk.connectReport()</code>.
      </SectionMessage>
    );
  }

  const { attachment } = file;
  const uploaded = new Date(attachment.created);

  return (
    <div>
      <p className="text-xs text-neutral-200 pb-2">
        {`${REPORT_FILENAME} from ${file.issueKey}`}
        {attachment.author?.displayName ? `, uploaded by ${attachment.author.displayName}` : ''}
        {Number.isNaN(uploaded.getTime()) ? '' : ` on ${uploaded.toLocaleString()}`}
      </p>
      <ReportRunner html={file.html} issues={issues} context={context} data={data} />
    </div>
  );
};

/** Runs the file as a worker report, or says why it can't (see `readFileDeclaration`). */
const ReportRunner: FC<RunnerProps & { html: string }> = ({ html, issues, context, data }) => {
  let message: string | undefined;
  let code: string | undefined;
  try {
    readFileDeclaration(html);
    code = extractWorkerCode(html);
    if (!code) message = `This ${REPORT_FILENAME} says it is a worker report but has no #report-worker script.`;
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }

  if (message || !code) {
    return (
      <SectionMessage title="The custom report could not run" appearance="error">
        {message}
      </SectionMessage>
    );
  }
  return <WorkerReport code={code} issues={issues} context={context} data={data} />;
};
