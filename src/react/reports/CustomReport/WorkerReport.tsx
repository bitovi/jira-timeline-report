import type { FC } from 'react';
import type { WorkerReportApi } from '../../../report-sdk/worker';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';
import { ThreadMessagePort, type Thread } from '@quilted/threads';
import { RemoteReceiver, RemoteRootRenderer } from '@remote-dom/react/host';

import { mountWorkerReport } from '../../../report-sdk/host';
import { REPORT_FRAME_URL } from './SandboxedReport';
import { components } from './remote/components';

export interface WorkerReportProps {
  /** The worker report's bundled code (from the file's `#report-worker` script). */
  code: string;
  /** Raw issues to send; `undefined` while they load. */
  issues: unknown[] | undefined;
  frameUrl?: string;
}

/**
 * A worker report (spec/045 remote-dom-worker): its code runs as a worker inside the report frame page
 * (no network, not reachable as a window), and what it renders is drawn here, in the app page, through
 * Remote DOM — only the allowlisted elements in `remote/components.tsx`, as real Atlaskit.
 */
export const WorkerReport: FC<WorkerReportProps> = ({ code, issues, frameUrl = REPORT_FRAME_URL }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const receiver = useMemo(() => new RemoteReceiver(), [code]);
  const [thread, setThread] = useState<Thread<WorkerReportApi> | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!frameRef.current) return;
    setError(null);
    let closed = false;
    let port: MessagePort | undefined;
    const report = mountWorkerReport(frameRef.current, code, {
      frameUrl,
      onError: setError,
      onConnect(connected) {
        if (closed) return;
        port = connected;
        const next = new ThreadMessagePort<WorkerReportApi>(connected);
        // `ThreadMessagePort` listens with `addEventListener`, which delivers nothing until the port is started.
        connected.start();
        next.imports.render(receiver.connection).catch((reason: unknown) => setError(new Error(String(reason))));
        setThread(next);
      },
    });

    return () => {
      closed = true;
      port?.close();
      report.destroy();
      setThread(null);
    };
  }, [code, frameUrl, receiver]);

  useEffect(() => {
    if (thread && issues) thread.imports.setIssues(issues).catch(() => {});
  }, [thread, issues]);

  return (
    <>
      {error && (
        <SectionMessage title="The custom report could not run" appearance="error">
          {error.message}
        </SectionMessage>
      )}
      {/* `contain: paint` keeps whatever the report draws inside this box, `position: fixed` included. */}
      <div
        data-report-output
        style={{ contain: 'paint', overflow: 'clip', isolation: 'isolate', position: 'relative', minHeight: 40 }}
      >
        <RemoteRootRenderer receiver={receiver} components={components} />
      </div>
      <div ref={frameRef} />
    </>
  );
};
