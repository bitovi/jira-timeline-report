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

// The app logs a report's warnings with console.warn; tests read them back.
const warnings: string[] = [];
const warn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  warnings.push(args.map(String).join(' '));
  warn(...args);
};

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
  /**
   * Mounts a worker report with the app's `WorkerReport` component, in the report frame at `workerFrameUrl` (the
   * static `report-frame.html`, under a per-test `/t/<token>/` prefix the preview server counts requests by).
   * `keep` mounts a second one next to the first instead of replacing it.
   */
  mountWorker(html: string, workerFrameUrl: string, { keep = false }: { keep?: boolean } = {}) {
    const previous = keep ? report : undefined;
    if (!keep) replace();
    const target = container.appendChild(document.createElement('div'));
    target.className = 'worker-report';
    const mounted = mountWorkerReport(target, html, workerFrameUrl);
    report = {
      sendIssues(issues) {
        previous?.sendIssues(issues);
        mounted.sendIssues(issues);
      },
      destroy() {
        previous?.destroy();
        mounted.destroy();
        target.remove();
      },
    };
  },
  /** Frames `url` (sandboxed or not) and records what it posts, for the frame page's own checks. */
  frameDirectly(url: string, { sandboxed }: { sandboxed: boolean }) {
    replace();
    const iframe = document.createElement('iframe');
    if (sandboxed) iframe.setAttribute('sandbox', 'allow-scripts');
    addEventListener('message', (event) => {
      if (event.source === iframe.contentWindow) messages.push({ __sandboxTest: 'from-frame', data: event.data });
    });
    iframe.src = url;
    container.append(iframe);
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
  warnings: () => warnings,
};

(window as unknown as { __harness: typeof harness }).__harness = harness;
export type Harness = typeof harness;
