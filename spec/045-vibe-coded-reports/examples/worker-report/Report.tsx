/**
 * Example worker report (spec/045 remote-dom-worker). Build it into a report.html with
 *   node scripts/custom-reports/build-worker-report.mjs
 * then attach that file to a saved report's work item and turn on "Custom reports: worker mode".
 */
import React, { useState } from 'react';
import {
  Button,
  Lozenge,
  startWorkerReport,
  type RawIssue,
  type WorkerReportProps,
} from '../../../../src/report-sdk/worker';

type Appearance = 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success';

// Raw issues have fields keyed by display name.
const field = (issue: RawIssue, name: string): unknown => (issue.fields as Record<string, unknown>)[name];
const named = (value: unknown): string =>
  value && typeof value === 'object' && 'name' in value ? String((value as { name: unknown }).name) : '';

const statusOf = (issue: RawIssue) => named(field(issue, 'Status')) || 'Unknown';
const categoryOf = (issue: RawIssue): string => {
  const status = field(issue, 'Status') as { statusCategory?: { key?: string } } | undefined;
  return status?.statusCategory?.key ?? '';
};
const APPEARANCE: Record<string, Appearance> = { done: 'success', indeterminate: 'inprogress', new: 'new' };

function Report({ issues }: WorkerReportProps) {
  const [hideDone, setHideDone] = useState(false);
  if (!issues) return <p>Loading issues…</p>;

  const shown = hideDone ? issues.filter((issue) => categoryOf(issue) !== 'done') : issues;
  const counts = new Map<string, number>();
  for (const issue of issues) counts.set(statusOf(issue), (counts.get(statusOf(issue)) ?? 0) + 1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>{`${issues.length} issue(s)`}</strong>
        {[...counts].map(([status, count]) => (
          <span key={status}>{`${status}: ${count}`}</span>
        ))}
        <Button appearance="primary" onClick={() => setHideDone((value) => !value)}>
          {hideDone ? 'Show done' : 'Hide done'}
        </Button>
      </div>
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', padding: 4 }}>Key</th>
            <th style={{ textAlign: 'left', padding: 4 }}>Summary</th>
            <th style={{ textAlign: 'left', padding: 4 }}>Type</th>
            <th style={{ textAlign: 'left', padding: 4 }}>Status</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((issue) => (
            <tr key={issue.key} style={{ borderTop: '1px solid #dfe1e6' }}>
              <td style={{ padding: 4 }}>
                <code>{issue.key}</code>
              </td>
              <td style={{ padding: 4 }}>{String(field(issue, 'Summary') ?? '')}</td>
              <td style={{ padding: 4 }}>{named(field(issue, 'Issue Type'))}</td>
              <td style={{ padding: 4 }}>
                <Lozenge appearance={APPEARANCE[categoryOf(issue)] ?? 'default'}>{statusOf(issue)}</Lozenge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

startWorkerReport(Report);
