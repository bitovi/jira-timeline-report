import type { FC } from 'react';
import type { MountedReport } from '../../../report-sdk/host';

import React, { useEffect, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';

import { mountReport } from '../../../report-sdk/host';

/** The auth server sends this page with the headers that cut a report off from the network (spec/045). */
export const REPORT_FRAME_URL = `${import.meta.env.VITE_AUTH_SERVER_URL}/report-frame`;

export interface SandboxedReportProps {
  html: string;
  /** Raw issues to send; `undefined` while they load. */
  issues: unknown[] | undefined;
  frameUrl?: string;
  /** Injectable for tests: jsdom has no frames, headers or WebRTC to check. */
  mount?: typeof mountReport;
}

/**
 * Runs a report's HTML in the sandbox and keeps it supplied with issues. `mountReport` refuses to run
 * the report in a browser that can't cut it off from the network; the reason shows here.
 */
export const SandboxedReport: FC<SandboxedReportProps> = ({
  html,
  issues,
  frameUrl = REPORT_FRAME_URL,
  mount = mountReport,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState<MountedReport | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    setError(null);
    const report = mount(containerRef.current, html, { frameUrl, onError: setError });
    setMounted(report);

    return () => {
      report.destroy();
      setMounted(null);
    };
  }, [html, frameUrl, mount]);

  useEffect(() => {
    if (mounted && issues) mounted.sendIssues(issues);
  }, [mounted, issues]);

  return (
    <>
      {error && (
        <SectionMessage title="The custom report could not run" appearance="error">
          {error.message}
        </SectionMessage>
      )}
      <div ref={containerRef} />
    </>
  );
};
