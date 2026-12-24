import type { ReportFile } from './useReportFile';

import React from 'react';
import { render, screen } from '@testing-library/react';

import { value } from '../../../can';
import { CustomReport } from './CustomReport';

let file: ReportFile;
vi.mock('./useReportFile', () => ({ useReportFile: () => file }));
vi.mock('./WorkerReport', () => ({
  WorkerReport: ({ code, issues, context, data }: any) => (
    <div data-testid="worker">
      {`${code} / ${issues ? issues.length : 'loading'} issues / v${context.version} / ` +
        `levels ${context.rollupLevels.map((level: any) => level.type)} / ${context.theme.ontrack.background} / ` +
        `rolled up ${data ? data.rolledUp.map((item: any) => item.key) : 'loading'}`}
    </div>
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

const LEVELS = [
  { type: 'Epic', hierarchyLevel: 1, calculation: 'widestRange' },
  { type: 'Story', hierarchyLevel: 0, calculation: 'parentOnly' },
];
const issue = (key: string) => ({
  id: key,
  key,
  fields: {
    Summary: key,
    'Issue Type': { name: 'Story', hierarchyLevel: 0 },
    Status: { name: 'To Do', statusCategory: { name: 'To Do' } },
    Created: '2026-01-01T00:00:00.000Z',
    'Fix versions': [],
  },
  changelog: [],
});

const renderReport = (
  reportId: string | undefined,
  issuesPromise: Promise<unknown[]> = Promise.resolve([]),
  config: unknown = {},
) =>
  render(
    <CustomReport
      savedReportIdObs={(value as any).with(reportId)}
      rawIssuesRequestDataObs={(value as any).with({ issuesPromise })}
      issueTimingCalculationsObs={(value as any).with(LEVELS)}
      normalizeConfigurationObs={(value as any).with(config)}
      theme={{ ontrack: { background: '#1D7AFC', text: '#ffffff' } }}
      teamData={{} as never}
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
    renderReport('r1', Promise.resolve([issue('IMP-99'), issue('IMP-100')]));

    expect(screen.getByText(/report\.html from RPT-7, uploaded by Ada/)).toBeInTheDocument();
    expect(
      await screen.findByText('draw() / 2 issues / v1 / levels Epic,Story / #1D7AFC / rolled up IMP-99,IMP-100'),
    ).toBeInTheDocument();
  });

  it('holds the rolled-up data back until the team settings have loaded, rather than sending it empty', async () => {
    file = readyFile(WORKER_FILE);
    renderReport('r1', Promise.resolve([issue('IMP-99')]), null);

    expect(await screen.findByText(/1 issues.*rolled up loading/)).toBeInTheDocument();
  });

  it('refuses a file with no worker declaration: iframe reports are shelved', () => {
    file = readyFile('<p>hi</p>');
    renderReport('r1');

    expect(screen.getByText('The custom report could not run')).toBeInTheDocument();
    expect(screen.getByText(/Iframe reports aren't supported/)).toBeInTheDocument();
    expect(screen.queryByTestId('worker')).not.toBeInTheDocument();
  });
});
