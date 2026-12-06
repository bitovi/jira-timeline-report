import type { ReportFile } from './useReportFile';

import React from 'react';
import { render, screen } from '@testing-library/react';

import { value } from '../../../can';
import { CustomReport } from './CustomReport';

let file: ReportFile;
vi.mock('./useReportFile', () => ({ useReportFile: () => file }));
vi.mock('./SandboxedReport', () => ({
  SandboxedReport: ({ html, issues }: { html: string; issues?: unknown[] }) => (
    <div data-testid="sandbox">{`${html} / ${issues ? issues.length : 'loading'} issues`}</div>
  ),
}));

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

  it('runs the file with the raw issues once they load, and says where it came from', async () => {
    file = {
      kind: 'ready',
      issueKey: 'RPT-7',
      html: '<p>hi</p>',
      attachment: {
        id: '10',
        filename: 'report.html',
        created: '2026-12-05T10:00:00.000Z',
        author: { displayName: 'Ada' },
      },
    };
    renderReport('r1', Promise.resolve([{ key: 'IMP-99' }, { key: 'IMP-100' }]));

    expect(screen.getByText(/report\.html from RPT-7, uploaded by Ada/)).toBeInTheDocument();
    expect(await screen.findByText('<p>hi</p> / 2 issues')).toBeInTheDocument();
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
