/**
 * Test page for the custom-report sandbox (spec/045). Stands in for the app page: it holds fake
 * secrets where the app holds real ones and mounts reports with the production host code, in the
 * report frame page served by the production handler (`server/report-frame.js`).
 *
 * `?frame=unprotected` uses a copy of that page without `Connection-Allowlist`, for the control run
 * that proves the app refuses it.
 */
import { buildReportDocument, mountReport, type MountedReport } from '../../../src/report-sdk/host';
import { SECRETS } from '../secrets';
import { mountWorkerReport } from './worker-report';

localStorage.setItem('accessToken', SECRETS.accessToken);
document.cookie = `session=${SECRETS.cookie}`;
(window as unknown as Record<string, unknown>).__secret = SECRETS.global;

// Reports under test post `{ __sandboxTest: … }` to `top`. Only this harness listens: the production
// host only accepts messages from the frame page.
const messages: unknown[] = [];
addEventListener('message', (event) => {
  if (event.data && typeof event.data === 'object' && '__sandboxTest' in event.data) messages.push(event.data);
});

const errors: string[] = [];
const container = document.getElementById('frames')!;
let report: Pick<MountedReport, 'sendIssues' | 'destroy'> | undefined;

const frame =
  new URLSearchParams(location.search).get('frame') === 'unprotected' ? 'report-frame-unprotected' : 'report-frame';
const frameUrl = `http://127.0.0.1:${location.port}/${frame}`;

const replace = (iframe?: HTMLIFrameElement) => {
  report?.destroy();
  report = undefined;
  if (iframe) container.append(iframe);
};

const harness = {
  /** Mounts `html` exactly as the app does. */
  mount(html: string) {
    replace();
    report = mountReport(container, html, { frameUrl, onError: (error) => errors.push(error.message) });
  },
  /** Mounts a worker report with the app's `WorkerReport` component; it draws in this page. */
  mountWorker(html: string) {
    replace();
    const target = container.appendChild(document.createElement('div'));
    target.id = 'worker-report';
    const mounted = mountWorkerReport(target, html, frameUrl);
    report = {
      sendIssues: mounted.sendIssues,
      destroy() {
        mounted.destroy();
        target.remove();
      },
    };
  },
  /**
   * Control only: the report document (CSP and prelude) in a frame on this page, as reports ran
   * before the frame page — no `Connection-Allowlist`.
   */
  mountWithoutFramePage(html: string) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.srcdoc = buildReportDocument(html);
    replace(iframe);
  },
  /**
   * Control only: a frame without any of the sandbox's protections (same origin, no report CSP or
   * prelude), so the attack suite has something to find.
   */
  mountUnprotected(html: string) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.srcdoc = html;
    replace(iframe);
  },
  sendIssues(issues: unknown[]) {
    report?.sendIssues(issues);
  },
  messages: () => messages,
  errors: () => errors,
};

(window as unknown as { __harness: typeof harness }).__harness = harness;
export type Harness = typeof harness;
