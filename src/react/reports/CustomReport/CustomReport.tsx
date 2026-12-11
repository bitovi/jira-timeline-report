import type { FC } from 'react';
import type { CanObservable } from '../../hooks/useCanObservable';
import type { Host } from '../../../jira-oidc-helpers/types';

import React, { Suspense, useEffect, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';

import { useCanObservable } from '../../hooks/useCanObservable';
import { REPORT_FILENAME, extractWorkerCode, readFileDeclaration } from '../../../report-sdk/host';
import { useFeatures } from '../../services/features';
import { useReportFile } from './useReportFile';
import { SandboxedReport } from './SandboxedReport';
import { WorkerReport } from './WorkerReport';

/** `rawIssuesRequestData` on routeData: the raw issues the report's Sources load. */
export interface RawIssuesRequestData {
  issuesPromise?: Promise<unknown[]> | unknown[];
}

export interface CustomReportProps {
  rawIssuesRequestDataObs: CanObservable<RawIssuesRequestData | undefined>;
  savedReportIdObs: CanObservable<string | undefined>;
  /** Where the app runs. */
  host?: Host;
}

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

/**
 * The `custom` report type (spec/045-vibe-coded-reports, first slice): runs the `report.html` attached
 * to the open saved report's work item, in a sandbox, and posts it `{ type: 'issues', bridge: '1', issues }` with
 * the raw issues the report's Sources load — again whenever they change.
 */
export const CustomReport: FC<CustomReportProps> = ({ rawIssuesRequestDataObs, savedReportIdObs, host }) => {
  const reportId = useCanObservable(savedReportIdObs);
  const issues = useRawIssues(useCanObservable(rawIssuesRequestDataObs));

  // Forge's CSP blocks the report's inline scripts until the manifest allows them (spec/045 §3.7):
  // the file would only show a blank frame.
  if (host === 'forge') {
    return (
      <SectionMessage title="Custom reports aren't available in the Jira app yet">
        This report runs a <code>{REPORT_FILENAME}</code>, which the Jira app can't do yet. Open it in the web version
        of Status Reports instead.
      </SectionMessage>
    );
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
      <CustomReportFile reportId={reportId} issues={issues} />
    </Suspense>
  );
};

const CustomReportFile: FC<{ reportId: string; issues: unknown[] | undefined }> = ({ reportId, issues }) => {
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
        Attach a file named <code>{REPORT_FILENAME}</code> to <strong>{file.issueKey}</strong>, then reload. It is sent
        this report's issues as <code>{"{ type: 'issues', bridge: '1', issues }"}</code>.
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
      <ReportRunner html={file.html} issues={issues} />
    </div>
  );
};

/** Runs the file the way its declaration says: in its own frame, or as a worker drawn in this page. */
const ReportRunner: FC<{ html: string; issues: unknown[] | undefined }> = ({ html, issues }) => {
  let render: ReturnType<typeof readFileDeclaration>['render'];
  try {
    render = readFileDeclaration(html).render;
  } catch (error) {
    return (
      <SectionMessage title="The custom report could not run" appearance="error">
        {error instanceof Error ? error.message : String(error)}
      </SectionMessage>
    );
  }

  if (render === 'iframe') return <SandboxedReport html={html} issues={issues} />;
  return <WorkerReportRunner html={html} issues={issues} />;
};

/** Worker reports are behind the `customReportWorker` feature flag. */
const WorkerReportRunner: FC<{ html: string; issues: unknown[] | undefined }> = ({ html, issues }) => {
  const { customReportWorker } = useFeatures();
  if (!customReportWorker) {
    return (
      <SectionMessage title="Worker reports are turned off">
        This <code>{REPORT_FILENAME}</code> was built for the worker sandbox. Turn on “Custom reports: worker mode” in
        Settings → Features to run it.
      </SectionMessage>
    );
  }

  const code = extractWorkerCode(html);
  if (!code) {
    return (
      <SectionMessage title="The custom report could not run" appearance="error">
        This <code>{REPORT_FILENAME}</code> says it is a worker report but has no <code>#report-worker</code> script.
      </SectionMessage>
    );
  }
  return <WorkerReport code={code} issues={issues} />;
};
