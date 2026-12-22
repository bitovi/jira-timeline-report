/**
 * Mounts a worker report (spec/045 § 0) with the app's own `WorkerReport` component, so the tests cover the real
 * host: `mountWorkerFrame`, the static report frame and its code, the injected SDK and the renderer.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { extractWorkerCode, readFileDeclaration } from '../../../src/report-sdk/host';
import { REPORT_CONTEXT_VERSION, type WorkerReportContext, type WorkerReportData } from '../../../src/report-sdk/types';
import { WorkerReport } from '../../../src/react/reports/CustomReport/WorkerReport';

export const CONTEXT: WorkerReportContext = {
  version: REPORT_CONTEXT_VERSION,
  rollupLevels: [],
  baseUrl: 'https://example.atlassian.net',
  compareTo: '2026-12-01T00:00:00.000Z',
  roundTo: 'day',
  teamData: { __GLOBAL__: { defaults: { tracks: 2 } } } as never,
  theme: { ontrack: { background: '#1D7AFC', text: '#ffffff' } },
};

const DATA = { rolledUp: [{ key: 'A-1', status: 'ontrack', due: '2026-12-31' }] } as WorkerReportData;

export function mountWorkerReport(container: HTMLElement, html: string, frameUrl: string) {
  readFileDeclaration(html);
  const code = extractWorkerCode(html);
  if (!code) throw new Error('no #report-worker script');
  const root = createRoot(container);
  const render = (issues: unknown[] | undefined) =>
    root.render(<WorkerReport code={code} issues={issues} context={CONTEXT} data={DATA} frameUrl={frameUrl} />);
  render(undefined);
  return { sendIssues: render, destroy: () => root.unmount() };
}
