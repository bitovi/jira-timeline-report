/**
 * Test page for the custom-report sandbox (spec/045). Stands in for the app page: it holds fake
 * secrets where the app holds real ones and mounts reports with the production host code.
 *
 * `?pageCsp=0` skips the page policy, for control runs that prove the tests can see an escape.
 */
import { ensurePageBlocksFrames, mountReport, type MountedReport } from '../../../src/report-sdk/host';
import { SECRETS } from '../secrets';

localStorage.setItem('accessToken', SECRETS.accessToken);
document.cookie = `session=${SECRETS.cookie}`;
(window as unknown as Record<string, unknown>).__secret = SECRETS.global;

// Reports under test post `{ __sandboxTest: … }` to their parent. Only this harness listens: the
// production host never does.
const messages: unknown[] = [];
addEventListener('message', (event) => {
  if (event.data && typeof event.data === 'object' && '__sandboxTest' in event.data) messages.push(event.data);
});

const errors: string[] = [];
const container = document.getElementById('frames')!;
let report: MountedReport | undefined;

const usePageCsp = new URLSearchParams(location.search).get('pageCsp') !== '0';
const ready = usePageCsp ? ensurePageBlocksFrames() : Promise.resolve();

const harness = {
  /** Resolves once the page policy is enforced (or skipped). */
  ready: () => ready.then(() => true),
  /** Mounts `html` exactly as the app does. */
  mount(html: string) {
    report?.destroy();
    report = mountReport(container, html, { onError: (error) => errors.push(error.message) });
  },
  /**
   * Control only: a frame without the sandbox's protections (same origin, no report CSP or prelude),
   * so the attack suite has something to find.
   */
  mountUnprotected(html: string) {
    report?.destroy();
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.srcdoc = html;
    container.append(iframe);
  },
  sendIssues(issues: unknown[]) {
    report?.sendIssues(issues);
  },
  messages: () => messages,
  errors: () => errors,
};

(window as unknown as { __harness: typeof harness }).__harness = harness;
export type Harness = typeof harness;
