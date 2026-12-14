import type { ReportFile } from './useReportFile';

import React from 'react';
import { render, screen } from '@testing-library/react';

import { value } from '../../../can';
import { CustomReport } from './CustomReport';

let file: ReportFile;
vi.mock('./useReportFile', () => ({ useReportFile: () => file }));
vi.mock('./WorkerReport', () => ({
  WorkerReport: ({ code, issues, context }: { code: string; issues?: unknown[]; context: { version: number } }) => (
    <div data-testid="worker">{`${code} / ${issues ? issues.length : 'loading'} issues / v${context.version}`}</div>
  ),
}));

const WORKER_FILE =
  '<script type="application/json" id="report-manifest">{"bridge":"2","render":"worker"}</script>' +
  '<script type="text/plain" id="report-worker">draw()</script>';

const readyFile = (html: string): ReportFile => ({
  kind: 'ready',
  issueKey: 'RPT-7',
  html,
  attachment: {
    id: '10',
    filename: 'report.html',
    created: '2026-12-05T10:00:00.000Z',
    author: { displayName: 'Ada' },
  },
});

const renderReport = (reportId: string | undefined, issuesPromise: Promise<unknown[]> = Promise.resolve([])) =>
  render(
    <CustomReport
      savedReportIdObs={(value as any).with(reportId)}
      rawIssuesRequestDataObs={(value as any).with({ issuesPromise })}
    />,
  );

describe('<CustomReport>', () => {
  it('asks for the report to be saved first', () => {
    renderReport(undefined);

    expect(screen.getByText('Save this report first')).toBeInTheDocument();
  });

  it('explains that legacy storage has nowhere to attach a file', () => {
    file = { kind: 'no-work-item' };
    renderReport('r1');

    expect(screen.getByText('Custom reports need a Reports space')).toBeInTheDocument();
  });

  it('names the work item to attach report.html to', () => {
    file = { kind: 'no-file', issueKey: 'RPT-7' };
    renderReport('r1');

    expect(screen.getByText('Attach a report.html')).toBeInTheDocument();
    expect(screen.getByText('RPT-7')).toBeInTheDocument();
  });

  it('runs a worker report with the raw issues and its context, and says where it came from', async () => {
    file = readyFile(WORKER_FILE);
    renderReport('r1', Promise.resolve([{ key: 'IMP-99' }, { key: 'IMP-100' }]));

    expect(screen.getByText(/report\.html from RPT-7, uploaded by Ada/)).toBeInTheDocument();
    expect(await screen.findByText('draw() / 2 issues / v1')).toBeInTheDocument();
  });

  it('refuses a file with no worker declaration: iframe reports are shelved', () => {
    file = readyFile('<p>hi</p>');
    renderReport('r1');

    expect(screen.getByText('The custom report could not run')).toBeInTheDocument();
    expect(screen.getByText(/Iframe reports aren't supported/)).toBeInTheDocument();
    expect(screen.queryByTestId('worker')).not.toBeInTheDocument();
  });

  // Forge's CSP blocks the report's inline scripts until the manifest allows them (spec/045 §3.7), so
  // the file would only show a blank frame there.
  it('says custom reports are not available yet in the Jira app, without loading the file', () => {
    file = { kind: 'no-file', issueKey: 'RPT-7' };
    render(
      <CustomReport
        host="forge"
        savedReportIdObs={(value as any).with('r1')}
        rawIssuesRequestDataObs={(value as any).with({ issuesPromise: Promise.resolve([]) })}
      />,
    );

    expect(screen.getByText("Custom reports aren't available in the Jira app yet")).toBeInTheDocument();
    expect(screen.queryByText('Attach a report.html')).not.toBeInTheDocument();
  });
});
