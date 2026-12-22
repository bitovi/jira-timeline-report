/**
 * The report frame page's code (spec/045 § 0 rows 3, 4, 12): `report-frame.html` loads this as one classic script.
 * It starts a worker report and draws what the worker sends. Report code never runs here, only in the worker.
 *
 * Security, in layers:
 * - The app frames this page with `sandbox="allow-scripts"` only: an opaque origin, no access to the app's storage,
 *   cookies or DOM, no popups, navigation of the top page, forms or downloads. It refuses to start otherwise
 *   (`self.origin !== 'null'`), so another site can't use it unsandboxed.
 * - The page's `<meta>` CSP: no network at all (`default-src 'none'`, `connect-src 'none'`), scripts only from our
 *   own files (`script-src 'self'`: no inline scripts, handlers or `javascript:` URLs), workers only from `blob:`.
 *   A `blob:` worker inherits this policy, so the report's code has no network either (no fetch, XHR, WebSocket,
 *   EventSource, nested workers that can fetch, or cross-origin `importScripts`).
 * - The renderer's blocklist (`blocklist.ts`): no scripts, frames, handlers, URLs or navigation in the output. The one
 *   exception, `<a href>` to a work item on the viewer's Jira site (`links.ts`), never navigates this page: a click
 *   becomes an `open` message, and the app checks the URL again before opening it.
 * - Only `parent` may send messages here, and the worker gets exactly one port, which this page owns: the drawing
 *   traffic never reaches the app page.
 *
 * Documented in docs/custom-reports-worker.md; update it with any change here (skill:
 * keeping-custom-report-docs-current).
 */
import { ThreadMessagePort } from '@quilted/threads';
import WORKER_SDK from 'virtual:report-worker-sdk';
import type { AppToFrame, FrameApi, FrameToApp, WorkerApi } from './protocol';
import { createFrameRenderer } from './renderer';
import { createEventForwarder } from './events';
import { createSizeReporter } from './size';
import { jiraLink } from './links';

const toApp = (message: FrameToApp) => parent.postMessage(message, '*');

function refuse() {
  document.body.textContent = 'This page only runs inside a sandboxed custom report frame.';
}

function start() {
  const output = document.getElementById('report-output')!;
  const warn = (message: string) => {
    console.warn(`[custom report] ${message}`);
    toApp({ type: 'warn', message });
  };
  // The viewer's Jira site, from the app's context: the only place links may go (`links.ts`).
  let linkBase: string | undefined;
  const renderer = createFrameRenderer(output, warn, {
    isCurrent: (element, seq) => forwarder.isCurrent(element, seq),
    linkBase: () => linkBase,
  });

  // The frame never navigates: a click on a link asks the app to open it, after checking it again. Middle clicks too.
  const openLink = (event: MouseEvent) => {
    const anchor = event.target instanceof Element ? event.target.closest('a') : null;
    if (!anchor || !output.contains(anchor)) return;
    event.preventDefault();
    if (event.type === 'auxclick' && event.button !== 1) return;
    const url = jiraLink(anchor.getAttribute('href'), linkBase);
    if (url) toApp({ type: 'open', url });
  };
  output.addEventListener('click', openLink, true);
  output.addEventListener('auxclick', openLink, true);

  let thread: ThreadMessagePort<WorkerApi, FrameApi> | undefined;
  let worker: Worker | undefined;
  let issues: Extract<AppToFrame, { type: 'issues' }> | undefined;

  const forwarder = createEventForwarder(output, renderer.idOf, (summary) => {
    thread?.imports.dispatch(summary).catch(() => {});
  });

  const size = createSizeReporter({
    measure: () => document.documentElement.getBoundingClientRect().height,
    send: (height) => toApp({ type: 'size', height }),
    warn,
    onFreeze: (frozen) => document.documentElement.toggleAttribute('data-scrolls', frozen),
  });
  new ResizeObserver(() => size.update()).observe(document.documentElement);

  const sendIssues = () => {
    if (thread && issues) thread.imports.setIssues(issues.issues, issues.context, issues.data).catch(() => {});
  };

  function startWorker(code: string) {
    // The SDK first, then the report's code, as one classic script: `report.html` declares no imports, and the
    // CSP would refuse them anyway.
    const url = URL.createObjectURL(new Blob([WORKER_SDK, '\n;\n', code], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      toApp({ type: 'error', message: event.message || 'The report failed.' });
    });

    const channel = new MessageChannel();
    worker.postMessage({ type: 'connect', port: channel.port2 }, [channel.port2]);
    thread = new ThreadMessagePort<WorkerApi, FrameApi>(channel.port1, {
      exports: {
        async listen(types) {
          forwarder.listen(types);
        },
      },
    });
    channel.port1.start();
    thread.imports
      .render(renderer.connection)
      .catch((error: unknown) => toApp({ type: 'error', message: String(error) }));
    sendIssues();
  }

  addEventListener('message', (event: MessageEvent) => {
    if (event.source !== parent) return;
    const data = event.data as AppToFrame | undefined;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'mount' && !worker && typeof data.code === 'string') {
      startWorker(data.code);
    } else if (data.type === 'issues' && Array.isArray(data.issues)) {
      issues = data;
      if (typeof data.context?.baseUrl === 'string') linkBase = data.context.baseUrl;
      sendIssues();
    }
  });

  toApp({ type: 'ready' });
}

// An opaque origin proves the app framed this page sandboxed. Unsandboxed, it would share the app's origin.
if (self.origin !== 'null' || parent === self) refuse();
else start();
