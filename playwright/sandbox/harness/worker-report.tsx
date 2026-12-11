/**
 * Mounts a worker report (spec/045 remote-dom-worker) with the app's own `WorkerReport` component, so
 * the test covers the real host: the report frame page, the port, Remote DOM and the allowlist.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { extractWorkerCode } from '../../../src/report-sdk/host';
import { WorkerReport } from '../../../src/react/reports/CustomReport/WorkerReport';

export function mountWorkerReport(container: HTMLElement, html: string, frameUrl: string) {
  const code = extractWorkerCode(html);
  if (!code) throw new Error('no #report-worker script');
  const root = createRoot(container);
  const render = (issues: unknown[] | undefined) =>
    root.render(<WorkerReport code={code} issues={issues} frameUrl={frameUrl} />);
  render(undefined);
  return { sendIssues: render, destroy: () => root.unmount() };
}
