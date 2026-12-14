/**
 * Entry point for a worker report (spec/045 remote-dom-worker). Bundle a report with this as one classic
 * script (see `scripts/custom-reports/build-worker-report.mjs`); the host starts it as a `blob:` worker
 * inside the report frame page, with no network, and draws what it renders in the app page as Atlaskit.
 *
 *   import { startWorkerReport, Lozenge } from '…/report-sdk/worker';
 *   startWorkerReport(({ issues }) => <div>{issues?.length ?? 'Loading…'} issues</div>);
 *
 * Nothing here is a security control: the sandbox and the host's allowlist are. This only makes React
 * work on Remote DOM's polyfilled DOM. What reports can use is documented in docs/custom-reports-worker.md.
 */
// Polyfills first: react-dom and the kit need `document` and `customElements` when they load.
import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import React, { useSyncExternalStore, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { Thread, type ThreadMessageTarget } from '@quilted/threads';
import type { RemoteConnection } from '@remote-dom/core';
import type { RemoteRootElement } from '@remote-dom/core/elements';
import type { RawIssue } from '../types';
import { installStyleShim } from './style-shim';
import { defineKitElements } from './kit';

export { Button, Lozenge } from './kit';
export type { RawIssue } from '../types';

export interface WorkerReportProps {
  /** The raw issues the report's Sources load (fields keyed by display name); `undefined` while loading. */
  issues: RawIssue[] | undefined;
}

/** What the worker exposes to the host over its one port. */
export interface WorkerReportApi {
  render(connection: RemoteConnection): Promise<void>;
  setIssues(issues: unknown[]): Promise<void>;
}

export function startWorkerReport(Report: ComponentType<WorkerReportProps>): void {
  installStyleShim(globalThis.Element);
  defineKitElements();

  let issues: RawIssue[] | undefined;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const Root = () => <Report issues={useSyncExternalStore(subscribe, () => issues)} />;

  const api: WorkerReportApi = {
    async render(connection) {
      const root = document.createElement('remote-root') as InstanceType<typeof RemoteRootElement>;
      root.connect(connection);
      document.body.append(root);
      createRoot(root).render(<Root />);
    },
    async setIssues(next) {
      issues = next as RawIssue[];
      listeners.forEach((listener) => listener());
    },
  };

  // The frame page sends exactly one `connect`, carrying the host's port. Later messages are ignored.
  let connected = false;
  self.addEventListener('message', (event: MessageEvent) => {
    if (connected || event.data?.type !== 'connect' || !(event.data.port instanceof MessagePort)) return;
    connected = true;
    const port: MessagePort = event.data.port;
    port.start();
    const target: ThreadMessageTarget = {
      send: (message, transferables) => port.postMessage(message, transferables ?? []),
      listen: (listener, { signal }) =>
        port.addEventListener('message', (message) => listener(message.data), { signal }),
    };
    new Thread<Record<string, never>, WorkerReportApi>(target, { exports: api });
  });
}
