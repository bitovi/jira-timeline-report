import type { FC } from 'react';
import type { MountedWorkerFrame } from '../../../report-sdk/host';
import type { WorkerReportContext, WorkerReportData } from '../../../report-sdk/types';

import React, { useEffect, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';

import { mountWorkerFrame } from '../../../report-sdk/host';
import { openExternal } from '../../../shared/open-external';

/**
 * Where `report-frame.html` is for a build with Vite `base` `base`. The plugin (`vite-plugin-report-frame.ts`) emits it
 * at the top of the output, next to `index.html`. The web build's base is `/`; Forge's is `./`, because Forge serves
 * the bundle under a path prefix, so the URL resolves against the app page's own address.
 */
export const reportFrameUrl = (base: string) => `${base}report-frame.html`;

/** `report-frame.html`, a static file in the app's own build. */
export const REPORT_FRAME_URL = reportFrameUrl(import.meta.env.BASE_URL);

export interface WorkerReportProps {
  /** The report's code (from the file's `#report-worker` script). */
  code: string;
  /** Raw issues to send; `undefined` while they load. */
  issues: unknown[] | undefined;
  context: WorkerReportContext;
  /** The same issues rolled up; `undefined` while its settings load. Nothing is sent until both are here. */
  data: WorkerReportData | undefined;
  frameUrl?: string;
}

/**
 * A worker report (spec/045 § 0): mounts the sandboxed report frame, which runs the report's code as a worker and
 * draws its output itself. Nothing the report draws reaches this page; the frame only tells it its height, errors and
 * warnings.
 */
export const WorkerReport: FC<WorkerReportProps> = ({ code, issues, context, data, frameUrl = REPORT_FRAME_URL }) => {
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
      // Web: a new tab. Forge: `router.open`, since its iframe can't open windows (shared/open-external.ts).
      onOpen: openExternal,
    });
    frameRef.current = frame;
    return () => {
      frame.destroy();
      frameRef.current = null;
    };
  }, [code, frameUrl]);

  useEffect(() => {
    if (issues && data) frameRef.current?.sendIssues(issues, context, data);
  }, [issues, context, data, code, frameUrl]);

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
