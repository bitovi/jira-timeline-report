/**
 * The worker report SDK (spec/045 § 0 rows 3, 7, 13). The report frame prepends this, built as one classic script,
 * to every worker report's code, so both ends of the channel always come from the same app build. Reports don't
 * bundle it; they call the global:
 *
 *   const { root, onIssues } = reportSdk.connectReport();
 *   onIssues((issues, context) => { root.textContent = `${issues.length} issues`; });
 *
 * Framework-neutral on purpose: Remote DOM's fake DOM, `@quilted/threads`, the style and form-control shims, event
 * re-dispatch and `connectReport`. Never React or another UI framework: reports bundle their own (React 19, Preact,
 * …) or use plain DOM calls.
 *
 * Nothing here is a security control. The report's code runs right after this in the same worker and can change
 * anything in it; the frame's renderer and CSP are the controls. What reports can use is documented in
 * docs/custom-reports-worker.md.
 */
// Polyfill first: it creates the fake `document` everything else uses.
import '@remote-dom/core/polyfill';
import type { RemoteConnection } from '@remote-dom/core';
import {
  BatchingRemoteConnection,
  RemoteRootElement,
  connectRemoteNode,
  disconnectRemoteNode,
  updateRemoteElementProperty,
} from '@remote-dom/core/elements';
import { ThreadMessagePort } from '@quilted/threads';
import type { FrameApi, WorkerApi } from '../frame/protocol';
import type { WorkerReportContext } from '../types';
import { fillDomGaps } from './dom-gaps';
import { installStyleShim } from './style-shim';
import { installFormControls } from './form-controls';
import { dispatchForwarded, trackListenedEvents } from './events';

type IssuesListener = (issues: unknown[], context: WorkerReportContext) => void;

export interface ConnectedReport {
  /** Everything drawn inside it is shown in the frame. Drawing before the issues arrive is fine. */
  root: Element;
  /** Calls `listener` with every issues update (and at once, if issues have arrived). Returns an unsubscribe. */
  onIssues(listener: IssuesListener): () => void;
}

export interface ReportSdk {
  connectReport(): ConnectedReport;
}

let connection: RemoteConnection | undefined;

fillDomGaps();
installStyleShim(globalThis.Element);
installFormControls(globalThis.Element, {
  mirror: (element, name, value) => updateRemoteElementProperty(element, name, value),
  // Records the value Remote DOM last "sent" without sending it: the frame already shows it. Otherwise a later write
  // of the previous value would be skipped as unchanged.
  remember(element, name, value) {
    disconnectRemoteNode(element);
    updateRemoteElementProperty(element, name, value);
    if (connection) connectRemoteNode(element, connection);
  },
});
customElements.define('remote-root', RemoteRootElement);

let root: InstanceType<typeof RemoteRootElement> | undefined;
const ensureRoot = () => {
  if (!root) {
    root = document.createElement('remote-root') as InstanceType<typeof RemoteRootElement>;
    document.body.append(root);
  }
  return root;
};

const listeners = new Set<IssuesListener>();
let latest: { issues: unknown[]; context: WorkerReportContext } | undefined;

// A listener's error surfaces as the worker's own error, which the frame reports to the app.
const call = (listener: IssuesListener) => {
  try {
    if (latest) listener(latest.issues, latest.context);
  } catch (error) {
    setTimeout(() => {
      throw error;
    });
  }
};

const sdk: ReportSdk = {
  connectReport() {
    return {
      root: ensureRoot(),
      onIssues(listener) {
        listeners.add(listener);
        call(listener);
        return () => listeners.delete(listener);
      },
    };
  },
};
(globalThis as unknown as { reportSdk: ReportSdk }).reportSdk = sdk;

let frame: ThreadMessagePort<FrameApi, WorkerApi> | undefined;
const listened = trackListenedEvents((types) => frame?.imports.listen(types).catch(() => {}));

const api: WorkerApi = {
  async render(remote) {
    connection = new BatchingRemoteConnection(remote);
    ensureRoot().connect(connection);
  },
  async setIssues(issues, context) {
    latest = { issues, context };
    listeners.forEach(call);
  },
  async dispatch(summary) {
    if (root) dispatchForwarded(root, summary);
  },
};

// The frame sends exactly one `connect`, carrying the only port. Anything else is ignored.
self.addEventListener('message', function onConnect(event: MessageEvent) {
  if (event.data?.type !== 'connect' || !(event.data.port instanceof MessagePort)) return;
  self.removeEventListener('message', onConnect);
  const port: MessagePort = event.data.port;
  frame = new ThreadMessagePort<FrameApi, WorkerApi>(port, { exports: api });
  port.start();
  const types = listened();
  if (types.length) frame.imports.listen(types).catch(() => {});
});
