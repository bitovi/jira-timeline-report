import type { FC } from 'react';
import type { MountedWorkerFrame } from '../../../report-sdk/host';
import type { WorkerReportContext } from '../../../report-sdk/types';

import React, { useEffect, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';

import { mountWorkerFrame } from '../../../report-sdk/host';

/** `report-frame.html`, a static file in the app's own build (see `vite-plugin-report-frame.ts`). */
export const REPORT_FRAME_URL = `${import.meta.env.BASE_URL}report-frame.html`;

export interface WorkerReportProps {
  /** The report's code (from the file's `#report-worker` script). */
  code: string;
  /** Raw issues to send; `undefined` while they load. */
  issues: unknown[] | undefined;
  context: WorkerReportContext;
  frameUrl?: string;
}

/**
 * A worker report (spec/045 § 0): mounts the sandboxed report frame, which runs the report's code as a worker and
 * draws its output itself. Nothing the report draws reaches this page; the frame only tells it its height, errors and
 * warnings.
 */
export const WorkerReport: FC<WorkerReportProps> = ({ code, issues, context, frameUrl = REPORT_FRAME_URL }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<MountedWorkerFrame | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    setError(null);
    const frame = mountWorkerFrame(containerRef.current, {
      code,
      frameUrl,
      onError: setError,
      onWarn: (message) => console.warn(`[custom report] ${message}`),
    });
    frameRef.current = frame;
    return () => {
      frame.destroy();
      frameRef.current = null;
    };
  }, [code, frameUrl]);

  useEffect(() => {
    if (issues) frameRef.current?.sendIssues(issues, context);
  }, [issues, context, code, frameUrl]);

  return (
    <>
      {error && (
        <SectionMessage title="The custom report could not run" appearance="error">
          {error.message}
        </SectionMessage>
      )}
      <div ref={containerRef} data-report-output />
    </>
  );
};
